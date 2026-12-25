import { sendLog } from '../../helpers';
import { officeViaConnector } from '../../office/officeCommand';
import { FlowAbortError } from '../runtime';
import { PICTURE_MAX_SIDE, readCropBox } from '../../convert/picture';
import type { CropBox } from '../../convert/picture';

export type ExportSourceKind = 'content' | 'reply' | 'answer' | 'file';

export type ExportFormat = 'pdf' | 'png' | 'webp' | 'jpg' | 'zip' | 'mp3' | 'srt' | 'mp4' | 'mkv' | 'qr';

export type ExportedFile =
  | {
    name: string;
    format: string;
    from: ExportSourceKind;
  }
  | { missing: 'reply' | 'answer' }
  | { refused: string };

export interface ExportFileRequest {
  format: ExportFormat;
  content: string;
  title: string;
  files: string[];
  crop?: CropBox;
  width?: number;
  track: string;
  burn?: boolean;
  signal?: AbortSignal;
  timeLimitMs?: number;
}

export type ExportFile = (request: ExportFileRequest) => Promise<ExportedFile>;

const MIN_CONVERT_MS = 30_000;

export const MAX_EXPORT_CALLS_PER_RUN = 3;

export const EXPORT_FILE_BRIEF = '- "export_file": Make/convert a FILE for the user: an answer as PDF/PNG/WebP (omit "content" for the replied-to message, else the last answer), or "file"(s): PDF, picture format/crop/size, zip, audio/video to MP3, subtitles (.srt) from or into a video, QR. config: "format" (REQUIRED). [+opts]';

export const EXPORT_FILE_LINE = '- "export_file": Make a FILE the user receives when they ask to convert, export or download something. You cannot attach files yourself: only the file this tool makes reaches the user, sent with your answer. config keys: "format" (REQUIRED: "pdf", "png", "webp", "jpg", "zip", "mp3", "srt", "mp4", "mkv" or "qr"), "content" (Markdown for an answer file, drawn in their card style — omit it to use the message the user replied to, else the last answer in this chat; write it only for something new, such as a table they asked for. For "qr": the text or link to encode. For "srt": subtitles you wrote, such as a translation), "title" (omit to use the content\'s own heading), "file" (files to convert instead, named as the file tools read them; several as a JSON array. "pdf": a Word/Excel/PowerPoint file, web page, .md, text or picture, or several pictures one per page; "png"/"jpg"/"webp": one picture in that format; "zip": all of them in one archive; "mp3": a video\'s or recording\'s sound; "srt": a video\'s own subtitle track; "mp4"/"mkv": a video and a subtitle file (.srt, .vtt, .ass), the subtitles added as a track the player shows — the video itself is not changed), "crop" (pictures: "left,top,right,bottom" of the area to keep, in thousandths of the picture\'s width and height, 0-1000 — look at the picture to place it), "width" (pictures: pixels, proportions kept), "track" (srt from a video: track number or language; default the first), "burn" (mp4/mkv: "true" draws the subtitles into the picture, for a player or site that shows no subtitle track; slow, the video is re-encoded) → returns: the file attached.';

const FORMATS: Readonly<Record<string, ExportFormat>> = {
  pdf: 'pdf',
  png: 'png',
  webp: 'webp',
  jpg: 'jpg',
  jpeg: 'jpg',
  image: 'png',
  picture: 'png',
  zip: 'zip',
  mp3: 'mp3',
  mpeg: 'mp3',
  audio: 'mp3',
  srt: 'srt',
  subtitles: 'srt',
  mp4: 'mp4',
  video: 'mp4',
  mkv: 'mkv',
  qr: 'qr',
  qrcode: 'qr',
  'qr code': 'qr',
};

export function readExportFormat(value: string | undefined): ExportFormat | null {
  return FORMATS[(value ?? '').trim().toLowerCase().replace(/^(?:\.|(?:application|audio|image|video)\/)/, '').replace(/[-_]/g, ' ')] ?? null;
}

export function readExportFiles(value: string | undefined): string[] {
  const text = (value ?? '').trim();
  if (!text) return [];
  if (text.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
    } catch {
    }
  }
  return text.split(/[\r\n|]+/).map((part) => part.trim()).filter(Boolean);
}

const PICTURE_FORMATS: ReadonlySet<ExportFormat> = new Set(['png', 'webp', 'jpg']);

export function exportRequestProblem(request: ExportFileRequest): string | null {
  const { format, files, content } = request;
  const count = files.length;
  const picture = PICTURE_FORMATS.has(format) && count > 0;
  if ((request.crop || request.width) && !picture) return '"crop" and "width" are for converting one picture: set "file" to it and "format" to "png", "jpg" or "webp".';
  if (PICTURE_FORMATS.has(format) && count > 1) return `"${format}" makes one picture: convert one file per call, or use "zip" or "pdf" for several.`;
  if (format === 'zip' && count === 0) return '"zip" needs "file": the files to put in it.';
  if (format === 'mp3' && count !== 1) return '"mp3" needs "file": the one video or recording to take the sound from.';
  if (format === 'srt' && count > 1) return '"srt" takes one video at a time.';
  if (format === 'srt' && count === 0 && !content) return '"srt" needs "file" (a video with subtitles) or "content" (the subtitles you wrote, in SRT form).';
  if (request.burn && format !== 'mp4' && format !== 'mkv') return '"burn" is for a video with subtitles: "format" "mp4" or "mkv".';
  if ((format === 'mp4' || format === 'mkv') && count !== 2) return `"${format}" needs "file": the video and the subtitle file to put into it, as a JSON array of the two.`;
  if (format === 'qr' && count > 0) return '"qr" encodes text: put the text or link in "content", not "file".';
  if (format === 'qr' && !content) return '"qr" needs "content": the text or link to encode.';
  return null;
}

const NONE_MADE = 'No file was made; never describe one as sent.';

function askedWrong(problem: string): { observation: string; status: 'error' } {
  return { observation: `ERROR: ${problem} ${NONE_MADE}`, status: 'error' };
}

const SOURCE_TEXT: Record<ExportSourceKind, string> = {
  content: 'the content you wrote',
  reply: 'the message the user replied to',
  answer: 'the last answer in this chat',
  file: 'the file you named',
};

export function exportObservation(result: ExportedFile, asked: ExportFormat): { observation: string; status: 'ok' | 'error' } {
  if ('refused' in result) {
    return askedWrong(result.refused);
  }
  if ('missing' in result) {
    return result.missing === 'reply'
      ? {
        observation: 'ERROR: The message the user replied to has no text to put in a file (it is a picture, a sticker or a file). Tell the user; never describe a file as sent.',
        status: 'error',
      }
      : {
        observation: 'ERROR: This chat has no earlier answer to put in a file. Write what the file should hold in "content", or ask the user which text they mean.',
        status: 'error',
      };
  }
  const switched = result.format === 'pdf' && asked !== 'pdf'
    ? ` It was too long for one ${asked.toUpperCase()} picture, so it is a PDF — tell the user.`
    : '';
  return {
    observation: `Attached "${result.name}", made from ${SOURCE_TEXT[result.from]}.${switched} It is in the workspace folder (Downloads/Yobi): other tools take it by that path. It goes out with your answer by itself; do not paste links or paths into the answer. In "finish", say in one short sentence what the file holds; do not repeat its text.`,
    status: 'ok',
  };
}

export interface ExportContext {
  exportFile?: ExportFile;
  exportCalls?: number;
  signal?: AbortSignal;
  remainingMs?: () => number;
  officeServer?: string;
}

const OFFICE_FORMAT = /^(docx?|word|pptx?|powerpoint|xlsx?|excel)$/;

export function officeFormatObservation(asked: string | undefined, officeServer: string | undefined): string | null {
  if (!OFFICE_FORMAT.test((asked ?? '').trim().toLowerCase().replace(/^\./, ''))) return null;
  if (officeServer) return `ERROR: export_file does not make Word, PowerPoint or Excel files. ${officeViaConnector(officeServer)}`;
  return 'ERROR: export_file does not make Word, PowerPoint or Excel files; the Office files connector does, and it is off. If the Yobi settings tools are here, offer to switch on "connector.office" (the user confirms; it works from their next message); else tell the user to switch it on under Settings › Connectors › Office files (it may first download OfficeCLI). Or offer a PDF now. Never describe a Word file as made.';
}

function readWidth(value: string | undefined): number | undefined | string {
  const text = (value ?? '').trim().replace(/px$/i, '');
  if (!text) return undefined;
  const width = Number(text);
  return Number.isInteger(width) && width >= 1 && width <= PICTURE_MAX_SIDE
    ? width
    : `"width" must be a whole number of pixels from 1 to ${PICTURE_MAX_SIDE}.`;
}

export async function runExportFile(
  config: Record<string, string>,
  ctx: ExportContext,
): Promise<{ observation: string; status: 'ok' | 'error' }> {
  const format = readExportFormat(config.format);
  const office = format ? null : officeFormatObservation(config.format, ctx.officeServer);
  if (office) return { observation: office, status: 'error' };
  if (!format) return askedWrong('"format" must be "pdf", "png", "webp", "jpg", "zip", "mp3", "srt", "mp4", "mkv" or "qr".');
  if (!ctx.exportFile) {
    return {
      observation: 'ERROR: Files cannot be sent here. Tell the user this chat cannot receive the file — never describe one as sent.',
      status: 'error',
    };
  }
  const crop = (config.crop ?? '').trim() ? readCropBox(config.crop) : undefined;
  if (typeof crop === 'string') return askedWrong(crop);
  const width = readWidth(config.width);
  if (typeof width === 'string') return askedWrong(width);
  const request: ExportFileRequest = {
    format,
    content: (config.content ?? '').trim(),
    title: (config.title ?? '').trim(),
    files: readExportFiles(config.file),
    track: (config.track ?? '').trim(),
    ...(/^(true|yes|1)$/i.test((config.burn ?? '').trim()) ? { burn: true } : {}),
    ...(crop ? { crop } : {}),
    ...(width ? { width } : {}),
    ...(ctx.signal ? { signal: ctx.signal } : {}),
    ...(ctx.remainingMs ? { timeLimitMs: Math.max(MIN_CONVERT_MS, ctx.remainingMs()) } : {}),
  };
  const problem = exportRequestProblem(request);
  if (problem) return askedWrong(problem);
  if ((ctx.exportCalls ?? 0) >= MAX_EXPORT_CALLS_PER_RUN) {
    return { observation: `ERROR: This answer already has ${MAX_EXPORT_CALLS_PER_RUN} files. Finish with them.`, status: 'error' };
  }
  ctx.exportCalls = (ctx.exportCalls ?? 0) + 1;
  try {
    return exportObservation(await ctx.exportFile(request), format);
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    if (ctx.signal?.aborted) throw new FlowAbortError();
    const message = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Agent] export_file failed: ${message}`);
    return { observation: `ERROR: The file could not be made: ${message}. Tell the user it was not made.`, status: 'error' };
  }
}
