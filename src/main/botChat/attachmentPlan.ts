import {
  BYOK_IMAGE_MAX_FILES,
  PROVIDER_ATTACHMENT_POLICIES,
  PROVIDER_URLS,
  isByokTargetUrl,
  isModelUrlHidden,
  providerFromUrl,
} from '../../shared/types';
import type { HiddenSources } from '../../shared/types';
import { RECORDING_EXTENSIONS, isByokImageFile, isTextLike, isUploadable, normalizeMime } from '../../shared/attachmentFormats';
import { byokTargetTakesImages } from '../providers/byokClient';
import { PROGRAM_EXTENSIONS, VIDEO_EXTENSIONS, declaredExtension } from '../executableFiles';

export { isTextLike, isUploadable } from '../../shared/attachmentFormats';

export const BOT_MEDIA_MAX_BYTES = 20 * 1024 * 1024;

export type BotMediaKind = 'photo' | 'document' | 'voice' | 'audio' | 'video';

const MAKES_A_FILE = new RegExp([
  'pdf', 'zip', 'mp3', 'srt', 'jpe?g', 'png', 'webp', 'qr',
  '轉檔', '转档', '轉成', '转成', '轉為', '转为', '轉換', '转换', '另存', '匯出', '导出', '修改', '改成', '編輯', '编辑',
  '打包', '壓縮', '压缩', '裁切', '裁剪', '剪裁', '縮小', '缩小', '放大', '抽出', '擷取', '撷取', '提取', '音[訊檔频]', '字幕',
  '\\bconvert', '\\bedit\\b', '\\bexport', '\\bextract', '\\bcrop', '\\bresize', '\\bcompress', '\\baudio\\b', '\\bsubtitles?\\b',
].join('|'), 'i');

export function asksForAFile(text: string): boolean {
  return MAKES_A_FILE.test(text);
}

const SOUND_TYPE = '\\b(?:mp3|m4a|wav|ogg|opus|flac|aac|amr|wma)s?\\b';

const NAMES_THE_RECORDING = new RegExp(`(?:[這这那][個个段則则份首支條条檔档]?|\\b(?:this|that))\\s*${SOUND_TYPE}`, 'gi');

const ANOTHER_SOUND_FILE = new RegExp([
  SOUND_TYPE, '\\bzip\\b',
  '轉檔', '转档', '打包', '壓縮', '压缩', '縮小', '缩小', '[變变]小', '裁切', '裁剪', '剪裁', '剪輯', '剪辑', '剪[掉短成]', '[截擷撷]取',
  '(?:只要|只留|保留)\\s*最?[前後后][一二兩两三四五十\\d\\s]+[秒分]', '(?:[聲声]音|音量)\\S{0,2}[大小]', '[雜杂]音', '成音[檔訊频]', '鈴聲', '铃声',
  '\\bcompress', '\\bsmaller\\b', '\\btrim', '\\bcrop', '\\b(?:cut|keep|only|remove) .{0,9}\\b(?:first|last) (?:\\d+ )?(?:minute|second)',
  '\\blouder\\b', '\\bnoise\\b', '\\bringtone', '\\b(?:to|into|as) an? audio file\\b',
].join('|'), 'i');

const WANTS_THE_WORDS = new RegExp([
  '文字', '文本', '逐字', '字稿', '字幕', '(?<![小演])[說说講讲][了的些過过啥到]', '(?:^|[幫帮]我|[請请])\\s*[聽听]', '[聽听][寫写打]',
  '[轉转][寫写]', '會議[記紀]錄', '会议[记纪][录要]', '摘要', '總結', '总结', '重點', '重点', '大綱', '大纲', '翻[譯译成]', '成[中英日韓韩]文',
  '什[麼么]', '[誰谁]', '告[訴诉]我', '待[辦办]', `(?:${SOUND_TYPE}|[錄录]音|音[檔訊频])\\s*[裡里中]`, '\\bpdf\\b', '\\bdocx?\\b', '\\btxt\\b', '\\bsrt\\b', '\\bword\\b', '\\btext\\b', 'transcri', 'summar', 'translat',
  '\\bsubtitles?\\b', '\\bkey points\\b', '\\baction items\\b', '\\bmeeting minutes\\b', '(?<!voice )\\bnotes\\b', '\\bwhat\\b', '\\bsa(?:y|ys|id|ying)\\b',
  '^\\s*(?:please )?listen', '\\b(?:to|into|in) (?:english|chinese|japanese|korean)\\b',
].join('|'), 'i');

const NEXT_WISH = /[，,。；;：:！!？?\n]|\.(?!\w)|[但而並并也還还]|只(?!留)|\b(?:and|but|also|just|only)\b/i;
const TURNED_DOWN = /(?:不(?:用|要|必|需|想)(?!的)|(?<!是)不是|[無无][需須须]|(?<![避以難难])免(?![費费得])|(?<![特分個个識识差區区])[別别]|勿|[跳略][過过]|\b(?:no|not|without|skip|dont|\w+n['’]t)\b)(.*)$/i;
const TURNED_DOWN_BEHIND = /^(?:[要了吧啦喔哦\s]|needed|necessary|required|wanted)*$/i;

function withoutTurnedDown(text: string): string {
  return text.split(NEXT_WISH).map((wish) => {
    const no = TURNED_DOWN.exec(wish);
    if (!no) return wish;
    return TURNED_DOWN_BEHIND.test(no[1]) ? '' : wish.slice(0, no.index);
  }).join('\n');
}

export function wantsConversion(text: string, candidate: AttachmentCandidate): boolean | 'too' {
  if (!isRecording(candidate)) return asksForAFile(text);
  const namesAnother = (part: string): boolean => ANOTHER_SOUND_FILE.test(part.replace(NAMES_THE_RECORDING, ' '));
  if (!namesAnother(text)) return false;
  const wanted = withoutTurnedDown(text);
  if (!WANTS_THE_WORDS.test(wanted)) return true;
  return namesAnother(wanted) && 'too';
}

export type AttachmentRejectReason =
  | 'too-large'
  | 'audio-unsupported'
  | 'video-unsupported'
  | 'format-unsupported'
  | 'provider-cannot-upload'
  | 'context-full';

export type AttachmentPlan =
  | { route: 'upload' }
  | { route: 'inline' }
  | { route: 'tools' }
  | { route: 'transcribe'; keep?: true }
  | { route: 'reject'; reason: AttachmentRejectReason };

export interface AttachmentPlanOptions {
  forTools?: boolean | 'too';
  hears?: boolean;
}

export interface AttachmentCandidate {
  kind: BotMediaKind;
  mimeType?: string;
  fileName?: string;
  sizeBytes?: number;
}

function isVideo({ kind, fileName }: AttachmentCandidate): boolean {
  return kind === 'video' || VIDEO_EXTENSIONS.has(declaredExtension(fileName));
}

export function isRecording(candidate: AttachmentCandidate): boolean {
  if (isVideo(candidate)) return false;
  const { kind, mimeType, fileName } = candidate;
  return kind === 'voice' || kind === 'audio'
    || normalizeMime(mimeType).startsWith('audio/') || RECORDING_EXTENSIONS.has(declaredExtension(fileName));
}

export function providerAttachmentCapacity(targetUrl: string): number {
  if (isByokTargetUrl(targetUrl)) return byokTargetTakesImages(targetUrl) ? BYOK_IMAGE_MAX_FILES : 0;
  return PROVIDER_ATTACHMENT_POLICIES[providerFromUrl(targetUrl)]?.maxFiles ?? 0;
}

export function resolveAttachmentPlan(
  candidate: AttachmentCandidate,
  targetUrl: string,
  options: AttachmentPlanOptions = {},
): AttachmentPlan {
  const { kind, mimeType, fileName, sizeBytes } = candidate;

  if (typeof sizeBytes === 'number' && sizeBytes > BOT_MEDIA_MAX_BYTES) {
    return { route: 'reject', reason: 'too-large' };
  }

  const mime = normalizeMime(mimeType);
  const ext = declaredExtension(fileName);
  if (PROGRAM_EXTENSIONS.has(ext)) return { route: 'reject', reason: 'format-unsupported' };

  const video = isVideo(candidate);
  if (video || isRecording(candidate)) {
    const { forTools, hears } = options;
    if (forTools === true || (forTools && !hears)) return { route: 'tools' };
    if (video) return { route: 'reject', reason: 'video-unsupported' };
    if (!hears) return { route: 'reject', reason: 'audio-unsupported' };
    return { route: 'transcribe', ...(forTools ? { keep: true } : {}) };
  }

  const capacity = providerAttachmentCapacity(targetUrl);
  const picturesOnly = isByokTargetUrl(targetUrl);
  const uploadOrRefuse = (picture: boolean): AttachmentPlan => (capacity > 0 && (picture || !picturesOnly)
    ? { route: 'upload' }
    : { route: 'reject', reason: 'provider-cannot-upload' });

  if (kind === 'photo') return uploadOrRefuse(true);

  if (isTextLike(mime, fileName)) return { route: 'inline' };
  if (isUploadable(mime, fileName)) return uploadOrRefuse(isByokImageFile(mime, fileName));

  return { route: 'reject', reason: 'format-unsupported' };
}

export function uploadFallbackUrl(hidden: HiddenSources): string {
  return isModelUrlHidden(PROVIDER_URLS.gemini, hidden) ? '' : PROVIDER_URLS.gemini;
}

export function uploadTargetFor(
  candidates: readonly AttachmentCandidate[],
  targetUrl: string,
  fallbackUrl: string,
): string {
  if (!fallbackUrl) return targetUrl;
  const refused = candidates.some((candidate) => {
    const plan = resolveAttachmentPlan(candidate, targetUrl);
    return plan.route === 'reject' && plan.reason === 'provider-cannot-upload';
  });
  return refused ? fallbackUrl : targetUrl;
}
