import { copyFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { t } from '../i18n';
import {
  BOT_MEDIA_MAX_BYTES,
  isRecording,
  providerAttachmentCapacity,
  resolveAttachmentPlan,
  uploadTargetFor,
  wantsConversion,
  type AttachmentCandidate,
  type AttachmentPlan,
  type AttachmentRejectReason,
} from '../botChat/attachmentPlan';
import { botMediaTempDir, deleteTempAttachments, readTextAttachment, safeLocalFileName } from '../botChat/mediaTemp';
import type { BotAgentMedia } from '../botChat/types';
import { localizeStepError } from '../flow/userError';
import type { MessageDownloadRequest } from '../line/lineMessageDownload';
import type { DownloadResult } from '../line/lineMediaRows';
import { firstPart, quotedRecording } from '../recordings/recordingText';
import { UPLOAD_CAPABLE_PROVIDER_LABELS } from '../../shared/types';
import type { AgentReplyContext } from '../../shared/types';
import type { LineSelfMediaRef, LineSelfMediaRow } from './mediaRows';

type FetchRoute = Exclude<AttachmentPlan['route'], 'reject'>;

const REJECT_KEYS: Readonly<Record<AttachmentRejectReason, string>> = {
  'too-large': 'bot.lineSelf.media.tooLarge',
  'audio-unsupported': 'bot.lineSelf.media.audio',
  'video-unsupported': 'bot.lineSelf.media.video',
  'format-unsupported': 'bot.lineSelf.media.format',
  'provider-cannot-upload': 'bot.lineSelf.media.providerCannotUpload',
  'context-full': 'bot.lineSelf.media.tooLarge',
};

export interface LineSelfMediaDeps {
  download?: (req: MessageDownloadRequest) => Promise<DownloadResult>;
  tokens: () => Promise<string[]>;
  fallbackUrl: string;
  transcribe?: (file: string, signal?: AbortSignal) => Promise<string>;
  strings: Record<string, string>;
  onLog: (message: string) => void;
  dir?: string;
}

export interface LineSelfMediaTarget {
  chatId: string;
  userId: string;
  targetUrl: string;
  asked?: string;
}

function candidateOf(row: LineSelfMediaRow): AttachmentCandidate {
  const size = typeof row.sizeBytes === 'number' ? { sizeBytes: row.sizeBytes } : {};
  if (row.kind === 'image') return { kind: 'photo', mimeType: 'image/jpeg', ...size };
  if (row.kind === 'audio') return { kind: 'audio', ...size };
  if (row.kind === 'video') return { kind: 'video', ...size };
  return { kind: 'document', ...(row.fileName ? { fileName: row.fileName } : {}), ...size };
}

function scratchName(row: LineSelfMediaRow, route: FetchRoute): string {
  if (route === 'inline') return safeLocalFileName(undefined, 'txt');
  const fallback = row.kind === 'image' ? 'jpg' : row.kind === 'video' ? 'mp4' : row.kind === 'audio' ? 'm4a' : 'bin';
  return safeLocalFileName(row.fileName, fallback);
}

export async function pinSavedCopy(row: LineSelfMediaRow): Promise<() => Promise<LineSelfMediaRow>> {
  const { localPath, ...onLine } = row;
  if (!localPath) return async () => row;
  const stamp = () => stat(localPath).then(({ size, mtimeMs }) => `${size}:${mtimeMs}`, () => '');
  const before = await stamp();
  return async () => (before !== '' && before === await stamp() ? row : onLine);
}

export async function fetchRow(row: LineSelfMediaRow, route: FetchRoute, target: Pick<LineSelfMediaTarget, 'chatId'>, deps: Pick<LineSelfMediaDeps, 'download' | 'tokens'>, dir: string): Promise<string> {
  const name = scratchName(row, route);
  if (row.localPath) {
    const { size } = await stat(row.localPath);
    if (size > BOT_MEDIA_MAX_BYTES) throw new Error(`the saved copy is ${size} bytes, over the cap`);
    await mkdir(dir, { recursive: true });
    const copy = join(dir, name);
    await copyFile(row.localPath, copy);
    return copy;
  }
  if (!deps.download) throw new Error('LINE PC cannot fetch files from LINE here');
  const result = await deps.download({ chatId: target.chatId, id: row.id, dir, fileName: name, maxBytes: BOT_MEDIA_MAX_BYTES, tokens: deps.tokens });
  if (result.status !== 'downloaded' || !result.saved_as) throw new Error(`${result.status}${result.note ? `: ${result.note}` : ''}`);
  return result.saved_as;
}

async function wordsIn(file: string, route: 'inline' | 'transcribe', sentWith: string, { transcribe }: LineSelfMediaDeps, signal?: AbortSignal): Promise<string | null> {
  if (route === 'transcribe' && transcribe) return quotedRecording([await transcribe(file, signal)], sentWith);
  const text = await readTextAttachment(file).catch(() => null);
  return text === null ? null : firstPart(text);
}

function replyFor(ref: LineSelfMediaRef, userId: string, text: string): AgentReplyContext | undefined {
  if (!ref.quoted && !text) return undefined;
  return {
    from: ref.senderName,
    text: text || ref.text,
    ...(ref.senderId === userId ? { asker: true as const } : {}),
  };
}

function refused(text: string, targetUrl: string): BotAgentMedia {
  return { refusal: text, attachments: [], targetUrl, dispose: async () => {} };
}

export function lineSelfMediaUnavailable(targetUrl: string, strings: Record<string, string>): BotAgentMedia {
  return refused(t(strings, 'bot.lineSelf.media.downloadFailed'), targetUrl);
}

export async function prepareLineSelfMedia(ref: LineSelfMediaRef, target: LineSelfMediaTarget, deps: LineSelfMediaDeps, signal?: AbortSignal): Promise<BotAgentMedia> {
  const dir = deps.dir ?? botMediaTempDir();
  const fetched: string[] = [];
  const dispose = (): Promise<void> => deleteTempAttachments(fetched, dir);
  const hears = Boolean(deps.transcribe && deps.fallbackUrl);
  const planTarget = uploadTargetFor(ref.rows.filter((row) => row.kind !== 'video').map(candidateOf), target.targetUrl, deps.fallbackUrl);
  const viaFallback = planTarget !== target.targetUrl;
  if (viaFallback) deps.onLog('[lineSelf] the bot model takes no uploads — this media goes to the fallback model');
  const capacity = providerAttachmentCapacity(planTarget);
  const attachments: string[] = [];
  const rejections: AttachmentRejectReason[] = [];
  let failures = 0;
  let unheard: unknown;
  let words = '';
  let uploads = 0;

  for (const row of ref.rows) {
    const candidate = candidateOf(row);
    const plan = resolveAttachmentPlan(candidate, planTarget, { forTools: wantsConversion(target.asked ?? '', candidate), hears });
    if (plan.route === 'reject') {
      rejections.push(plan.reason);
      continue;
    }
    if (plan.route === 'upload' && uploads >= capacity) {
      failures += 1;
      continue;
    }
    let file: string;
    try {
      file = await fetchRow(row, plan.route, target, deps, dir);
      fetched.push(file);
    } catch (err: unknown) {
      deps.onLog(`[lineSelf] could not fetch message ${row.id}: ${err instanceof Error ? err.message : String(err)}`);
      failures += 1;
      continue;
    }
    if (plan.route === 'upload' || plan.route === 'tools') {
      if (plan.route === 'upload') uploads += 1;
      attachments.push(file);
      continue;
    }
    const kept = plan.route === 'transcribe' && plan.keep === true;
    if (kept) attachments.push(file);
    try {
      const found = await wordsIn(file, plan.route, ref.text, deps, signal);
      if (found === null) rejections.push('format-unsupported');
      else words = found;
    } catch (err: unknown) {
      deps.onLog(`[lineSelf] could not write down message ${row.id}: ${err instanceof Error ? err.message : String(err)}`);
      unheard = err;
      if (!kept) failures += 1;
    } finally {
      if (!kept) await deleteTempAttachments([file], dir);
    }
  }

  if (attachments.length === 0 && !words) {
    await dispose();
    if (unheard !== undefined) return refused(localizeStepError(unheard, deps.strings), target.targetUrl);
    const key = rejections.length > 0 ? REJECT_KEYS[rejections[0]] : 'bot.lineSelf.media.downloadFailed';
    return refused(t(deps.strings, key, { providers: UPLOAD_CAPABLE_PROVIDER_LABELS }), target.targetUrl);
  }
  const skipped = rejections.length + failures;
  if (skipped > 0) deps.onLog(`[lineSelf] ${skipped} of ${ref.rows.length} picture(s) or file(s) not handed to the model`);
  const replyTo = replyFor(ref, target.userId, words);
  return {
    attachments,
    targetUrl: planTarget,
    ...(replyTo ? { replyTo } : {}),
    ...(viaFallback ? { failureText: t(deps.strings, 'bot.lineSelf.media.fallbackFailed') } : {}),
    dispose,
  };
}

export function defaultMediaPrompt({ rows }: LineSelfMediaRef, strings: Record<string, string>): string {
  if (rows.every((row) => row.kind === 'image')) return t(strings, 'bot.lineSelf.media.defaultPrompt.image');
  if (rows.every((row) => isRecording(candidateOf(row)))) return t(strings, 'bot.lineSelf.media.defaultPrompt.recording');
  return t(strings, 'bot.lineSelf.media.defaultPrompt.document');
}
