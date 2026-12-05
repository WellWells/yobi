import { copyFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { t } from '../i18n';
import {
  BOT_MEDIA_MAX_BYTES,
  providerAttachmentCapacity,
  resolveAttachmentPlan,
  uploadTargetFor,
  type AttachmentCandidate,
  type AttachmentPlan,
  type AttachmentRejectReason,
} from '../botChat/attachmentPlan';
import { botMediaTempDir, deleteTempAttachments, readTextAttachment, safeLocalFileName } from '../botChat/mediaTemp';
import type { BotAgentMedia } from '../botChat/types';
import type { MessageDownloadRequest } from '../line/lineMessageDownload';
import type { DownloadResult } from '../line/lineMediaRows';
import { UPLOAD_CAPABLE_PROVIDER_LABELS } from '../../shared/types';
import type { AgentReplyContext } from '../../shared/types';
import type { LineSelfMediaRef, LineSelfMediaRow } from './mediaRows';

const INLINE_TEXT_MAX = 4_096;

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
  strings: Record<string, string>;
  onLog: (message: string) => void;
  dir?: string;
}

export interface LineSelfMediaTarget {
  chatId: string;
  userId: string;
  targetUrl: string;
  forTools?: boolean;
}

function candidateOf(row: LineSelfMediaRow): AttachmentCandidate {
  const size = typeof row.sizeBytes === 'number' ? { sizeBytes: row.sizeBytes } : {};
  if (row.kind === 'image') return { kind: 'photo', mimeType: 'image/jpeg', ...size };
  if (row.kind === 'audio') return { kind: 'audio', ...size };
  if (row.kind === 'video') return { kind: 'video', ...size };
  return { kind: 'document', ...(row.fileName ? { fileName: row.fileName } : {}), ...size };
}

function planOf(row: LineSelfMediaRow, targetUrl: string, forTools: boolean): AttachmentPlan {
  return resolveAttachmentPlan(candidateOf(row), targetUrl, { forTools });
}

function scratchName(row: LineSelfMediaRow, route: 'upload' | 'inline' | 'tools'): string {
  if (route === 'inline') return safeLocalFileName(undefined, 'txt');
  const fallback = row.kind === 'image' ? 'jpg' : row.kind === 'video' ? 'mp4' : row.kind === 'audio' ? 'm4a' : 'bin';
  return safeLocalFileName(row.fileName, fallback);
}

async function fetchRow(row: LineSelfMediaRow, route: 'upload' | 'inline' | 'tools', target: LineSelfMediaTarget, deps: LineSelfMediaDeps, dir: string): Promise<string> {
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

export async function prepareLineSelfMedia(ref: LineSelfMediaRef, target: LineSelfMediaTarget, deps: LineSelfMediaDeps): Promise<BotAgentMedia> {
  const dir = deps.dir ?? botMediaTempDir();
  const fetched: string[] = [];
  const dispose = (): Promise<void> => deleteTempAttachments(fetched, dir);
  const forTools = target.forTools === true;
  const planTarget = uploadTargetFor(ref.rows.filter((row) => row.kind !== 'video').map(candidateOf), target.targetUrl, deps.fallbackUrl);
  const viaFallback = planTarget !== target.targetUrl;
  if (viaFallback) deps.onLog('[lineSelf] the bot model takes no uploads — this media goes to the fallback model');
  const capacity = providerAttachmentCapacity(planTarget);
  const attachments: string[] = [];
  const rejections: AttachmentRejectReason[] = [];
  let failures = 0;
  let inlineText = '';
  let uploads = 0;

  for (const row of ref.rows) {
    const plan = planOf(row, planTarget, forTools);
    if (plan.route === 'reject') {
      rejections.push(plan.reason);
      continue;
    }
    if ((plan.route === 'upload' && uploads >= capacity) || (plan.route === 'inline' && inlineText)) {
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
    const text = await readTextAttachment(file).catch(() => null);
    await deleteTempAttachments([file], dir);
    if (text === null) rejections.push('format-unsupported');
    else inlineText = text.slice(0, INLINE_TEXT_MAX);
  }

  if (attachments.length === 0 && !inlineText) {
    await dispose();
    const key = rejections.length > 0 ? REJECT_KEYS[rejections[0]] : 'bot.lineSelf.media.downloadFailed';
    return refused(t(deps.strings, key, { providers: UPLOAD_CAPABLE_PROVIDER_LABELS }), target.targetUrl);
  }
  const skipped = rejections.length + failures;
  if (skipped > 0) deps.onLog(`[lineSelf] ${skipped} of ${ref.rows.length} picture(s) or file(s) not handed to the model`);
  const replyTo = replyFor(ref, target.userId, inlineText);
  return {
    attachments,
    targetUrl: planTarget,
    ...(replyTo ? { replyTo } : {}),
    ...(viaFallback ? { failureText: t(deps.strings, 'bot.lineSelf.media.fallbackFailed') } : {}),
    dispose,
  };
}

export function defaultMediaPrompt(ref: LineSelfMediaRef, strings: Record<string, string>): string {
  const pictures = ref.rows.every((row) => row.kind === 'image');
  return t(strings, pictures ? 'bot.lineSelf.media.defaultPrompt.image' : 'bot.lineSelf.media.defaultPrompt.document');
}
