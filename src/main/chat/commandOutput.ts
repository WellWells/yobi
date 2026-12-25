import {
  buildOutputMarkdown,
  ensureConversationHeader,
  saveOutput,
  titleFromPrompt,
  upgradeConversationTitle,
} from '../output';
import { resolveConversationPath } from '../conversationIndex';
import type { MarkdownOptions } from '../output';
import { getOutputDir } from '../files';
import { sendLog } from '../helpers';
import { isPersonsFile } from '../people/peoplePaths';
import { deliverTempChatResult } from '../tempChat';
import { tokenMetaFields } from '../../shared/tokenEstimate';
import type { TokenUsage } from '../../shared/tokenEstimate';
import { attachmentMetaNames, threadTurnCount } from '../../shared/conversationDoc';
import type { TurnButton, TurnMeta } from '../../shared/conversationDoc';
import type { MemoryNote } from '../../shared/userMemory';
import type { TurnPostCard } from '../../shared/postCard';
import { STOCK_CHARTS_PER_TURN, type TurnStockChart } from '../../shared/stockChart';
import { WEATHER_CHARTS_PER_TURN, type TurnWeatherChart } from '../../shared/weatherChart';
import { WIDGETS_PER_TURN, type TurnWidget } from '../../shared/widgets/turnWidgets';
import type { TurnPlace } from '../../shared/placeLine';
import { appendConversationTurn, loadConversation } from './conversationStore';
import { dropFailedTurnsOfRun } from './failedTurns';

export interface CommandResult {
  displayText?: string;
  conversationPath?: string | undefined;
  markdownOptions: MarkdownOptions;
  prompt: string;
  asked?: string;
  response: string;
  providerLabel: string;
  command?: string;
  attachments?: string[];
  attachmentFiles?: string[];
  usage?: TokenUsage;
  runId?: string;
  stepTitle?: string;
  choices?: string[];
  memoryNotes?: MemoryNote[];
  recap?: string;
  fileLabel?: string;
  startedAt?: number;
  buttons?: TurnButton[];
  files?: string[];
  imageSources?: number[];
  imageRetries?: string[];
  chatMedia?: string[];
  xPost?: string;
  place?: TurnPlace;
  postCard?: TurnPostCard;
  stockCharts?: TurnStockChart[];
  weatherCharts?: TurnWeatherChart[];
  widgets?: TurnWidget[];
  needsDownloadTools?: boolean;
}

export function turnMetaFor(args: CommandResult): TurnMeta {
  const attached = attachmentMetaNames(args.attachments ?? []);
  const choices = (args.choices ?? []).map((choice) => choice.replace(/-->/g, '--')).filter(Boolean);
  const buttons = (args.buttons ?? [])
    .map((b) => ({ l: b.l.replace(/-->/g, '--'), i: b.i.replace(/-->/g, '--'), ...(b.p ? { p: b.p.replace(/-->/g, '--') } : {}) }))
    .filter((b) => b.l && b.i);
  return {
    p: args.providerLabel,
    ...(args.displayText ? { lyrics: args.displayText } : {}),
    t: new Date().toISOString(),
    ...(args.startedAt !== undefined ? { d: Math.max(0, Date.now() - args.startedAt) } : {}),
    ...(args.command ? { c: args.command } : {}),
    ...(attached.length > 0 ? { a: attached } : {}),
    ...(args.attachmentFiles?.length ? { af: args.attachmentFiles } : {}),
    ...(args.runId ? { r: args.runId } : {}),
    ...(args.runId && args.stepTitle ? { st: args.stepTitle.replace(/-->/g, '--') } : {}),
    ...(choices.length > 0 ? { ch: choices } : {}),
    ...(args.memoryNotes?.length ? { mem: args.memoryNotes } : {}),
    ...(args.usage ? tokenMetaFields(args.usage) : {}),
    ...(args.recap !== undefined ? { rc: args.recap } : {}),
    ...(buttons.length > 0 ? { bt: buttons } : {}),
    ...(args.files?.length ? { fl: args.files.map((f) => f.replace(/-->/g, '--')) } : {}),
    ...(args.imageSources?.length ? { im: args.imageSources } : {}),
    ...(args.imageRetries?.some(Boolean) ? { ir: args.imageRetries } : {}),
    ...(args.chatMedia?.length ? { mv: args.chatMedia.map((f) => f.replace(/-->/g, '--')) } : {}),
    ...(args.xPost ? { xp: args.xPost } : {}),
    ...(args.place ? { pl: { ...args.place, u: args.place.u.replace(/-->/g, '--%3E') } } : {}),
    ...(args.postCard ? { pc: args.postCard } : {}),
    ...(args.stockCharts?.length ? { sc: args.stockCharts.slice(0, STOCK_CHARTS_PER_TURN) } : {}),
    ...(args.weatherCharts?.length ? { wc: args.weatherCharts.slice(0, WEATHER_CHARTS_PER_TURN).map((chart) => ({ ...chart, n: chart.n.replace(/-->/g, '--') })) } : {}),
    ...(args.widgets?.length ? { wg: args.widgets.slice(0, WIDGETS_PER_TURN) } : {}),
    ...(args.needsDownloadTools ? { dt: 1 as const } : {}),
  };
}

export function deliverCommandResultToTempChat(args: CommandResult): void {
  const meta = turnMetaFor(args);
  deliverTempChatResult({
    content: buildOutputMarkdown({
      ...args.markdownOptions,
      turnMeta: { ...args.markdownOptions.turnMeta, ...meta },
    }),
    turn: { prompt: args.prompt, response: args.response, meta },
  });
}

async function nameOpenedConversation(target: string, args: CommandResult): Promise<void> {
  const { markdownOptions } = args;
  const placeholders = new Set([args.prompt, args.asked ?? ''].map(titleFromPrompt).filter(Boolean));
  for (const placeholder of placeholders) {
    await upgradeConversationTitle(target, placeholder, markdownOptions.title);
  }
  await ensureConversationHeader(target, {
    provider: markdownOptions.provider ?? '',
    providerLabel: markdownOptions.providerLabel ?? 'Provider',
    timestampLabel: markdownOptions.timestampLabel ?? 'Time',
  });
}

async function awaitsFirstAnswer(target: string): Promise<boolean> {
  try {
    const loaded = await loadConversation(target);
    return loaded !== null && threadTurnCount(loaded.doc.turns) === 0;
  } catch {
    return false;
  }
}

export async function saveCommandOutput(args: CommandResult): Promise<string> {
  const { conversationPath, markdownOptions, prompt, response } = args;

  if (conversationPath) {
    try {
      const target = await resolveConversationPath({ path: conversationPath });
      if (!target) throw new Error(`${conversationPath} no longer exists`);
      if (args.runId) await dropFailedTurnsOfRun(target, args.runId);
      const first = await awaitsFirstAnswer(target);
      await appendConversationTurn(target, { prompt, response, meta: turnMetaFor(args) });
      if (first) {
        await nameOpenedConversation(target, args).catch((err: unknown) => {
          sendLog(`⚠️ Could not name the conversation (${err instanceof Error ? err.message : String(err)})`);
        });
      }
      return target;
    } catch (err: unknown) {
      if (isPersonsFile(conversationPath)) throw err;
      const detail = err instanceof Error ? err.message : String(err);
      sendLog(`⚠️ Could not append the command result to its conversation (${detail}) — saving as a new file`);
    }
  }

  const { m: _mode, ...meta } = turnMetaFor(args);
  const outputDir = await getOutputDir();
  return saveOutput({
    ...markdownOptions,
    turnMeta: { ...markdownOptions.turnMeta, ...meta },
    outputDir,
    ...(args.fileLabel ? { fileLabel: args.fileLabel } : {}),
  });
}
