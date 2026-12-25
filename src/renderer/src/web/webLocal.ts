import { IPC } from '../../../shared/types';
import type { AttachmentStashRequest, StashedAttachment, TurnFileAction } from '../../../shared/types';
import { turnMediaKind } from '../../../shared/turnMedia';
import { WEB_UPLOADS_AT_ONCE } from '../../../shared/webApp';
import type { WebFile, WebUpload } from '../../../shared/webApp';
import { keepSentFile, mediaSrc } from '../utils/mediaSrc';
import { deviceMotion, deviceTextScale, deviceTheme, deviceZoom, keepDeviceMotion, keepDeviceTheme, keepDeviceZoom } from './deviceLook';
import { Refused, upload } from './webApi';

async function copyText(text: string): Promise<true> {
  if (window.isSecureContext && navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.style.cssText = 'position:fixed;top:0;opacity:0;font-size:1rem';
  const host = document.activeElement?.closest('[role="dialog"]') ?? document.body;
  host.append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) throw new Error('copy');
  return true;
}

export function saveFile({ name, url }: WebFile): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

function nameOf(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || 'yobi';
}

function saveFromComputer(filePath: string): void {
  const src = mediaSrc(filePath);
  saveFile({ name: nameOf(filePath), url: src.startsWith('blob:') ? src : `${src}&save` });
}

const BUSY_MS = 500;
let sending = 0;
const waiting: (() => void)[] = [];

async function send(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<WebUpload> {
  if (sending >= WEB_UPLOADS_AT_ONCE) await new Promise<void>((resolve) => { waiting.push(resolve); });
  else sending += 1;
  try {
    for (;;) {
      try {
        return await upload<WebUpload>(name, bytes);
      } catch (err: unknown) {
        if (!(err instanceof Refused && err.code === 'busy')) throw err;
        await new Promise((resolve) => { setTimeout(resolve, BUSY_MS); });
      }
    }
  } finally {
    const next = waiting.shift();
    if (next) next();
    else sending -= 1;
  }
}

async function stash({ name, mimeType, data }: AttachmentStashRequest): Promise<StashedAttachment> {
  const bytes = data as Uint8Array<ArrayBuffer>;
  const kept = await send(name, bytes);
  if (turnMediaKind(kept.path)) keepSentFile(kept.path, new Blob([bytes], { type: mimeType || kept.mimeType }));
  return kept;
}

type Answer = (...args: never[]) => unknown;

const ANSWERS: Readonly<Record<string, Answer>> = {
  [IPC.COPY_TEXT_TO_CLIPBOARD]: copyText,
  [IPC.COPY_FILES_TO_CLIPBOARD]: (files: string[]) => { files.forEach(saveFromComputer); return files.length; },
  [IPC.OPEN_EXTERNAL_URL]: (url: string) => { window.open(url, '_blank', 'noopener'); },
  [IPC.TURN_FILE_ACTION]: (action: TurnFileAction, filePath: string) => {
    if (action === 'open' && turnMediaKind(filePath)) window.open(mediaSrc(filePath), '_blank');
    else saveFromComputer(filePath);
    return true;
  },
  [IPC.ATTACHMENT_STASH_BYTES]: stash,
  [IPC.ATTACHMENT_FROM_CLIPBOARD]: () => null,
  [IPC.CLIPBOARD_PASTE_PATHS]: () => [],
  [IPC.REGION_CAPTURE_TAKE]: () => null,
  [IPC.START_FILE_DRAG]: () => undefined,
  [IPC.WINDOW_MINIMIZE]: () => undefined,
  [IPC.WINDOW_MAXIMIZE]: () => undefined,
  [IPC.WINDOW_CLOSE]: () => undefined,
  [IPC.WINDOW_IS_MAXIMIZED]: () => false,
  [IPC.SET_HOTKEY_PAUSED]: () => undefined,
  [IPC.CONVERSATION_MENU_STATE]: () => undefined,
  [IPC.GET_SYSTEM_TEXT_SCALE]: deviceTextScale,
  [IPC.GET_THEME]: deviceTheme,
  [IPC.UPDATE_THEME]: keepDeviceTheme,
  [IPC.GET_MARKDOWN_ZOOM]: deviceZoom,
  [IPC.UPDATE_MARKDOWN_ZOOM]: keepDeviceZoom,
  [IPC.GET_BACKDROP_MOTION]: deviceMotion,
  [IPC.UPDATE_BACKDROP_MOTION]: keepDeviceMotion,
};

export const PAGE_ANSWERS: readonly string[] = Object.keys(ANSWERS);

export async function answerHere(channel: string, args: unknown[]): Promise<unknown> {
  return (ANSWERS[channel] as (...args: unknown[]) => unknown)(...args);
}
