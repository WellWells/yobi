import type { AgentReplyContext } from '../../shared/types';
import { linkCommandFor } from '../../shared/builtinFlows';
import { addressedText, linkRequestText } from '../botChat/wakeWord';
import { looksLikePath } from '../botChat/commands';
import { t } from '../i18n';
import { forwardedFromOf, repliedLinkOf } from './replyContext';
import { clearRetiredButtons, retireAskButtons } from './askButtons';
import type { TelegramContext, TelegramCommandOptions } from './commandOptions';
import { mayChat, noteUse, admitPaced } from './requestAccess';
import { dispatchBuiltin, handleAgentAnswer, runBuiltin, telegramSent, type Begun } from './agentRuns';
import { runLinkFlow, runOverheardLink } from './flowRuns';
import { beginBotWork, type BotWork } from '../botChat/botWork';
import { workKeyOf } from './requestTurns';

async function handleTypedAnswer(ctx: TelegramContext, options: TelegramCommandOptions, answer: string, work?: BotWork, begun?: Begun): Promise<void> {
  if (ctx.chat && ctx.from) {
    await clearRetiredButtons(ctx.api, retireAskButtons(ctx.chat.id, ctx.from.id), options.getStrings(), answer);
  }
  await handleAgentAnswer(ctx, options, answer, work, begun);
}

export async function handleSpokenWords(ctx: TelegramContext, options: TelegramCommandOptions, said: string, work: BotWork, begun: Begun): Promise<void> {
  if (!ctx.chat || !ctx.from) return;
  if (options.hasPendingAgentAsk?.(ctx.chat.id, ctx.from.id, telegramSent(ctx.message))) {
    await handleTypedAnswer(ctx, options, said, work, begun);
    return;
  }
  options.onDropAgentAsk?.(ctx.chat.id, ctx.from.id);
  await runBuiltin(ctx, options, { key: 'agent', input: said, targetUrl: options.getLlmDirect().targetUrl, command: 'direct' }, work, begun);
}

export interface TelegramRequestLine {
  ctx: TelegramContext;
  said: string;
  linkFromReply?: boolean;
  forwardedFrom?: string;
}

export type HoldRequestLine = (line: TelegramRequestLine) => void;

export function requestLineKey(line: Pick<TelegramRequestLine, 'ctx'>): string {
  return `${line.ctx.chat?.id ?? 0}:${line.ctx.from?.id ?? 0}`;
}

async function startRequest(options: TelegramCommandOptions, line: TelegramRequestLine, work: BotWork): Promise<void> {
  const { ctx } = line;
  const ticket = await admitPaced(ctx, options);
  if (!ticket) return;
  if (await runLinkFlow(ctx, options, line.said, ticket, work, !line.linkFromReply)) return;
  const run = {
    key: 'agent' as const,
    input: line.said,
    targetUrl: options.getLlmDirect().targetUrl,
    command: 'direct',
    ...(line.linkFromReply ? { linkFromReply: true } : {}),
  };
  await dispatchBuiltin(ctx, options, run, ticket, work);
}

function forwardedContext(lines: readonly TelegramRequestLine[]): AgentReplyContext {
  const names = [...new Set(lines.map((line) => line.forwardedFrom ?? '').filter(Boolean))];
  return { from: names.join(', '), text: lines.map((line) => line.said).join('\n\n') };
}

export async function startRequestLines(options: TelegramCommandOptions, lines: readonly TelegramRequestLine[]): Promise<void> {
  const [first] = lines;
  if (!first) return;
  const { chat, from } = first.ctx;
  const work = beginBotWork(workKeyOf(first.ctx));
  try {
    if (!chat || !from || !(await mayChat(options, from.id, chat.id))) return;
    await startLines(options, first, lines, work);
  } finally {
    work.finish();
  }
}

async function startLines(
  options: TelegramCommandOptions,
  first: TelegramRequestLine,
  lines: readonly TelegramRequestLine[],
  work: BotWork,
): Promise<void> {
  const sites = options.linkSites?.();
  if (lines.length === 1) {
    await startRequest(options, first, work);
    return;
  }
  if (lines.every((line) => linkCommandFor(linkRequestText(line.said), sites))) {
    for (const line of lines) {
      if (work.ended()) return;
      const own = beginBotWork(workKeyOf(line.ctx));
      await startRequest(options, line, own).finally(own.finish);
    }
    return;
  }
  const own = lines.filter((line) => line.forwardedFrom === undefined);
  const forwarded = lines.filter((line) => line.forwardedFrom !== undefined);
  const asked = own.length > 0 && forwarded.length > 0;
  options.onLog(`[telegram] ${lines.length} lines from ${first.ctx.from?.id ?? '?'} taken as one request${asked ? ` (${forwarded.length} forwarded)` : ''}`);
  const ticket = await admitPaced(first.ctx, options);
  if (!ticket) return;
  const onlyForwarded = own.length === 0;
  const run = {
    key: 'agent' as const,
    input: (asked ? own : lines).map((line) => line.said).join(onlyForwarded ? '\n\n' : '\n'),
    targetUrl: options.getLlmDirect().targetUrl,
    command: 'direct',
    ...(asked ? { replyTo: forwardedContext(forwarded) } : {}),
  };
  await dispatchBuiltin(first.ctx, options, run, ticket, work);
}

export async function handleDirectMessage(ctx: TelegramContext, options: TelegramCommandOptions, hold?: HoldRequestLine): Promise<void> {
  const rawText = ctx.message?.text ?? '';
  const text = rawText.trim();
  if (!text || !ctx.from || !ctx.chat) return;
  const request = async (line: TelegramRequestLine): Promise<void> => {
    if (hold) hold(line);
    else await startRequestLines(options, [line]);
  };

  const answersAgent = options.hasPendingAgentAsk?.(ctx.chat.id, ctx.from.id, telegramSent(ctx.message)) ?? false;

  if (ctx.chat.type === 'private') {
    if (!options.isPairedUser(ctx.from.id)) {
      noteUse(options, ctx.from, ctx.chat.id);
      return;
    }
    if (answersAgent) {
      await handleTypedAnswer(ctx, options, text);
      return;
    }
    const mention = extractBotMention(rawText, ctx.message?.entities, options.getBotUsername?.() ?? '');
    const forwardedFrom = forwardedFromOf(ctx.message, ctx.from.id);
    await request({
      ctx,
      said: (mention.mentioned ? mention.prompt : text) || text,
      ...(forwardedFrom !== undefined ? { forwardedFrom } : {}),
    });
    return;
  }

  if (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup') return;
  if (!options.allowGroupCommands()) return;
  const match = groupRequest(rawText, ctx.message?.entities, options.getBotUsername?.() ?? '');
  if (!match.mentioned || (match.byName && !(await mayChat(options, ctx.from.id, ctx.chat.id)))) {
    await runOverheardLink(ctx, options, text);
    return;
  }
  noteUse(options, ctx.from, ctx.chat.id);
  if (!(await mayChat(options, ctx.from.id, ctx.chat.id))) {
    options.onLog(`[telegram] group mention from ${ctx.from.id} in ${ctx.chat.id} — not allowed to use the bot there, ignored`);
    return;
  }
  const repliedLink = match.prompt ? null : repliedLinkOf(ctx.message);
  const prompt = repliedLink ?? match.prompt;
  if (!prompt || (prompt.startsWith('/') && !looksLikePath(prompt))) {
    await ctx.reply(t(options.getStrings(), 'telegram.direct.mentionUsage'));
    return;
  }
  if (answersAgent) {
    await handleTypedAnswer(ctx, options, prompt);
    return;
  }
  await request({ ctx, said: prompt, ...(repliedLink ? { linkFromReply: true } : {}) });
}

export function extractBotMention(
  text: string,
  entities: Array<{ type: string; offset: number; length: number }> | undefined,
  botUsername: string,
): { mentioned: boolean; prompt: string } {
  if (!botUsername) return { mentioned: false, prompt: '' };
  const needle = `@${botUsername.toLowerCase()}`;
  const tagged = (entities ?? [])
    .filter((e) => e.type === 'mention')
    .filter((e) => text.slice(e.offset, e.offset + e.length).toLowerCase() === needle);
  const ranges = (tagged.length > 0 ? tagged : untaggedMentions(text, botUsername))
    .sort((a, b) => b.offset - a.offset);
  if (ranges.length === 0) return { mentioned: false, prompt: '' };
  let prompt = text;
  for (const range of ranges) {
    prompt = prompt.slice(0, range.offset) + prompt.slice(range.offset + range.length);
  }
  return { mentioned: true, prompt: prompt.trim() };
}

export function groupRequest(
  text: string,
  entities: Parameters<typeof extractBotMention>[1],
  botUsername: string,
): { mentioned: boolean; prompt: string; byName?: true } {
  const match = extractBotMention(text, entities, botUsername);
  if (match.mentioned) return match;
  const said = addressedText(text);
  return said === null ? match : { mentioned: true, prompt: said, byName: true };
}

function untaggedMentions(text: string, botUsername: string): Array<{ offset: number; length: number }> {
  if (!/^\w+$/.test(botUsername)) return [];
  const pattern = new RegExp(`(?<!\\w)@${botUsername}(?!\\w)`, 'gi');
  return [...text.matchAll(pattern)].map((m) => ({ offset: m.index, length: m[0].length }));
}
