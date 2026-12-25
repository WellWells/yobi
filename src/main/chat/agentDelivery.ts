import { IPC } from '../../shared/types';
import { type TurnPlace } from '../../shared/placeLine';
import { pickConversationTitle } from '../../shared/conversationTitle';
import { attachmentMetaNames, type TurnButton } from '../../shared/conversationDoc';
import { listOutputFiles } from '../files';
import { deliverCommandResultToTempChat, saveCommandOutput } from './commandOutput';
import { keptAttachmentPaths } from './turnAttachments';
import { dropRepeatedLines } from './repeatedLines';
import { isTempChatMode } from '../tempChat';
import { sendToRenderer } from '../helpers';
import { getProviderLabel } from '../providers';
import type { TurnStockChart } from '../../shared/stockChart';
import type { TurnWeatherChart } from '../../shared/weatherChart';
import type { TurnWidget } from '../../shared/widgets/turnWidgets';
import { choiceAsStored } from '../flow/agent/shellApproval';
import type { TokenUsage } from '../../shared/tokenEstimate';
import type { CommandOrigin } from './commandOrigin';
import type { MemoryNote } from '../../shared/userMemory';
import type { Strings, AgentRunOutcome } from './agentRunRequest';

export interface DeliverArgs {
  displayText?: string;
  providerName?: string;
  prompt: string;
  title: string;
  answer: string;
  resolvedTarget: string;
  strings: Strings;
  origin: CommandOrigin;
  command: string;
  conversationPath?: string;
  usage?: TokenUsage;
  attachments?: string[];
  runId?: string;
  stepTitle?: string;
  choices?: string[];
  memoryNotes?: MemoryNote[];
  recap?: string;
  fileLabel?: string;
  startedAt?: number;
  pictures?: string[];
  documents?: string[];
  leadPhotos?: string[];
  place?: TurnPlace;
  buttons?: TurnButton[];
  stockCharts?: TurnStockChart[];
  weatherCharts?: TurnWeatherChart[];
  widgets?: TurnWidget[];
}

export function lyricsDisplay(answer: string, shown: ReadonlySet<string>): string {
  const own = answer ? dropRepeatedLines(answer, shown) : '';
  return [...(own ? [own] : []), ...shown].join('\n\n');
}

export function isEphemeralDelivery(origin: CommandOrigin): boolean {
  return origin === 'app' && isTempChatMode();
}

export async function deliverResult(args: DeliverArgs): Promise<AgentRunOutcome> {
  const {
    prompt, title, answer, resolvedTarget, strings, origin, command,
    conversationPath, usage, attachments, runId, stepTitle, choices, memoryNotes, recap, fileLabel, startedAt, pictures, documents,
    leadPhotos, displayText, place, buttons, stockCharts, weatherCharts, widgets,
  } = args;
  const conversationTitle = pickConversationTitle({ resolved: title, prompt });
  const shown = [...(leadPhotos ?? []), ...(pictures ?? [])];
  const drawn = {
    ...(displayText ? { displayText } : {}),
    ...(shown.length > 0 ? { chatMedia: shown } : {}),
    ...(documents?.length ? { files: documents } : {}),
    ...(place ? { place } : {}),
    ...(buttons?.length ? { buttons } : {}),
    ...(stockCharts?.length ? { stockCharts } : {}),
    ...(weatherCharts?.length ? { weatherCharts } : {}),
    ...(widgets?.length ? { widgets } : {}),
  };
  const sent = {
    ...(displayText && !pictures?.length && !documents?.length && !leadPhotos?.length && !memoryNotes?.length ? { inlineLyrics: true as const } : {}),
    ...(pictures?.length ? { files: pictures } : {}),
    ...(documents?.length ? { documents } : {}),
    ...(leadPhotos?.length ? { leadPhotos } : {}),
  };
  const attached = attachmentMetaNames(attachments ?? []);
  const attachmentFiles = await keptAttachmentPaths(attachments ?? [], isEphemeralDelivery(origin));
  const markdownOptions = {
    prompt,
    turnMeta: {
      c: command,
      ...(attached.length > 0 ? { a: attached } : {}),
      ...(runId ? { r: runId } : {}),
      ...(choices?.length ? { ch: choices.map(choiceAsStored) } : {}),
      ...(memoryNotes?.length ? { mem: memoryNotes } : {}),
    },
    response: answer,
    title: conversationTitle,
    provider: args.providerName ?? getProviderLabel(resolvedTarget),
    providerLabel: strings['md.provider'] ?? 'Provider',
    promptLabel: strings['md.prompt'] ?? 'Prompt',
    responseLabel: strings['md.response'] ?? 'Response',
    timestampLabel: strings['md.timestamp'] ?? 'Time',
  };

  if (isEphemeralDelivery(origin)) {
    deliverCommandResultToTempChat({
      markdownOptions,
      prompt,
      response: answer,
      providerLabel: markdownOptions.provider,
      command,
      ...(attachments?.length ? { attachments, attachmentFiles } : {}),
      ...(usage ? { usage } : {}),
      ...(runId ? { runId } : {}),
      ...(stepTitle ? { stepTitle } : {}),
      ...(choices?.length ? { choices } : {}),
      ...(memoryNotes?.length ? { memoryNotes } : {}),
      ...(recap !== undefined ? { recap } : {}),
      ...(startedAt !== undefined ? { startedAt } : {}),
      ...drawn,
    });
    return { success: true, answer: displayText ?? answer, title: conversationTitle, ...(memoryNotes?.length ? { memoryNotes } : {}), ...sent };
  }

  const filePath = await saveCommandOutput({
    conversationPath,
    markdownOptions,
    prompt: markdownOptions.prompt,
    response: markdownOptions.response,
    providerLabel: markdownOptions.provider,
    command,
    ...(attachments?.length ? { attachments, attachmentFiles } : {}),
    ...(runId ? { runId } : {}),
    ...(stepTitle ? { stepTitle } : {}),
    ...(choices?.length ? { choices } : {}),
    ...(memoryNotes?.length ? { memoryNotes } : {}),
    ...(recap !== undefined ? { recap } : {}),
    ...(fileLabel ? { fileLabel } : {}),
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...drawn,
    usage,
  });
  sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
  return { success: true, filePath, answer: displayText ?? answer, title: conversationTitle, ...(memoryNotes?.length ? { memoryNotes } : {}), ...sent };
}
