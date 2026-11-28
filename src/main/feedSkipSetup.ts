import type { FeedKindsResult, FeedSkipTryResult } from '../shared/feedSkip';
import { isPreviewableFeedUrl } from '../shared/feedPreview';
import { config } from './config';
import { feedPreviewError } from './feedPreview';
import type { RssFeedItem } from './feedParse';
import {
  buildFeedKindsPrompt,
  FEED_ANALYSIS_MAX_ITEMS,
  judgeFeedItems,
  parseFeedKinds,
  parseSkipRules,
  type SkipAsk,
} from './flow/skills/feedSkip';
import { feedItemTitle, readFeed } from './flow/skills/rssRead';
import { FlowAbortError } from './flow/runtime';
import { sendLog } from './helpers';
import { t } from './i18n';
import type { OneShotReply } from './chat/oneShot';

/** One prompt to the model, as the setup asks it (`runOneShot` in the app). */
export type SetupAsk = (providerUrl: string, prompt: string, signal: AbortSignal) => Promise<OneShotReply>;

const EXAMPLES_PER_KIND = 2;

/** The model a step with this field would judge with: its own, else the default, as at run time. */
function judgeModel(providerUrl: string): string {
  return providerUrl.trim() || config.targetUrl;
}

type FeedRead = { items: RssFeedItem[] } | { status: 'empty' } | { status: 'error'; message: string };

async function latestItems(url: string, signal: AbortSignal, strings: Record<string, string>): Promise<FeedRead> {
  const address = url.trim();
  if (!isPreviewableFeedUrl(address)) return { status: 'error', message: t(strings, 'flow.skill.rss.url.error') };
  try {
    const { items } = await readFeed(address, signal);
    if (items.length === 0) return { status: 'empty' };
    return { items: items.slice(0, FEED_ANALYSIS_MAX_ITEMS) };
  } catch (err) {
    if (signal.aborted) throw new FlowAbortError();
    const raw = err instanceof Error ? err.message : String(err);
    sendLog(`📡 [Flow] Feed skip setup could not read ${address}: ${raw}`);
    return { status: 'error', message: feedPreviewError(raw, strings) };
  }
}

interface SetupAsker {
  ask: SkipAsk;
  /** The model's last failure, already in the user's words; unset when only its answers were unreadable. */
  failure: () => string | undefined;
}

/** The model's answer, or a thrown error: a stop as `FlowAbortError`, a failure in the user's words. */
function askVia(ask: SetupAsk, providerUrl: string, signal: AbortSignal): SetupAsker {
  let failure: string | undefined;
  return {
    failure: () => failure,
    ask: async (prompt) => {
      const reply = await ask(providerUrl, prompt, signal);
      if (reply.ok) return reply.reply;
      if (reply.reason === 'cancelled') throw new FlowAbortError();
      failure = reply.error;
      throw new Error(reply.error);
    },
  };
}

/** The kinds of article the feed's latest items fall into, largest first, for the user to tick. */
export async function analyzeFeedKinds(
  url: string,
  providerUrl: string,
  signal: AbortSignal,
  strings: Record<string, string>,
  locale: string,
  ask: SetupAsk,
): Promise<FeedKindsResult> {
  try {
    const read = await latestItems(url, signal, strings);
    if (!('items' in read)) return read;
    const answer = await askVia(ask, judgeModel(providerUrl), signal).ask(buildFeedKindsPrompt(read.items, locale));
    let kinds;
    try {
      kinds = parseFeedKinds(answer, read.items.length);
    } catch (err) {
      sendLog(`⚠️ [Flow] Feed kinds answer unreadable: ${err instanceof Error ? err.message : String(err)}`);
      return { status: 'error', message: t(strings, 'flow.skill.rss.skip.analyzeUnreadable') };
    }
    return {
      status: 'kinds',
      total: read.items.length,
      kinds: kinds.map((kind) => ({
        name: kind.name,
        count: kind.items.length,
        examples: kind.items.slice(0, EXAMPLES_PER_KIND).map((i) => feedItemTitle(read.items[i])),
      })),
    };
  } catch (err) {
    if (signal.aborted || (err instanceof Error && err.name === 'FlowAbortError')) return { status: 'cancelled' };
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}

/** The feed's latest items as a run with these rules would judge them. */
export async function trySkipRules(
  url: string,
  rulesText: string,
  providerUrl: string,
  signal: AbortSignal,
  strings: Record<string, string>,
  locale: string,
  ask: SetupAsk,
): Promise<FeedSkipTryResult> {
  const rules = parseSkipRules(rulesText);
  if (rules.length === 0) return { status: 'error', message: t(strings, 'flow.skill.rss.skip.noRules') };
  try {
    const read = await latestItems(url, signal, strings);
    if (!('items' in read)) return read;
    const asker = askVia(ask, judgeModel(providerUrl), signal);
    const { verdicts, failedBatches, firstError } = await judgeFeedItems(read.items, rules, asker.ask, locale);
    // A try that could not judge some items would report them as kept: say it failed instead.
    if (failedBatches > 0) {
      sendLog(`⚠️ [Flow] Skip rules try: ${failedBatches} batch(es) not judged (${firstError})`);
      return { status: 'error', message: asker.failure() ?? t(strings, 'flow.skill.rss.skip.analyzeUnreadable') };
    }
    return {
      status: 'items',
      items: read.items.map((item, i) => ({
        title: feedItemTitle(item),
        link: item.link,
        ...(verdicts[i]?.skip ? { rule: verdicts[i].rule, ...(verdicts[i].reason ? { reason: verdicts[i].reason } : {}) } : {}),
      })),
    };
  } catch (err) {
    if (signal.aborted || (err instanceof Error && err.name === 'FlowAbortError')) return { status: 'cancelled' };
    return { status: 'error', message: err instanceof Error ? err.message : String(err) };
  }
}
