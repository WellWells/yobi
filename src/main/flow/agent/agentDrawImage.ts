import { parseImageRequest } from '../../../shared/imageRequest';
import type { ImageProvider } from '../../../shared/imageRequest';
import { sendLog } from '../../helpers';
import { FlowAbortError } from '../runtime';
import { withStopSignal } from '../stopSignal';

export interface DrawnPictures {
  count: number;
  provider: string;
  reply: string;
  limit?: boolean;
  paths?: string[];
  instead?: string;
}

export type DrawImage = (prompt: string, provider: ImageProvider | null) => Promise<DrawnPictures>;

export const MAX_DRAW_CALLS_PER_RUN = 3;

const REPLY_CHARS = 300;

export const DRAW_IMAGE_BRIEF = '- "draw_image": Make a PICTURE the user asks for; you cannot draw yourself, only pictures it returns reach the user. config: "prompt" (the whole picture, written from what you have read; REQUIRED). [+opts]';

export const DRAW_IMAGE_LINE ='- "draw_image": Make a PICTURE the user asks for (illustration, photo, poster, a style such as chibi or watercolor). You cannot draw yourself: only pictures this tool returns reach the user, attached to your answer. config keys: "prompt" (the whole picture — subject, style, any text on it — written from what you have read, since the drawer sees nothing else; REQUIRED), "provider" ("chatgpt" only when the user asks for ChatGPT/GPT; default Gemini) → returns: how many pictures were attached, and their paths for a connector that sends files.';

export interface DrawContext {
  drawImage?: DrawImage;
  userWords?: () => string;
  drawCalls?: number;
  signal?: AbortSignal;
}

function readProvider(value: string | undefined): ImageProvider | null {
  const named = (value ?? '').trim().toLowerCase();
  if (/^(?:chat\s*gpt|gpt|openai|dall)/.test(named)) return 'chatgpt';
  return named.startsWith('gemini') ? 'gemini' : null;
}

function said(provider: string, reply: string): string {
  const flat = reply.replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  return ` ${provider} said: "${flat.length > REPLY_CHARS ? `${flat.slice(0, REPLY_CHARS)}…` : flat}"`;
}

export function drawObservation(result: DrawnPictures): { observation: string; status: 'ok' | 'error' } {
  const words = said(result.provider, result.reply);
  const standIn = result.instead ? ` (${result.instead}'s picture limit is used up)` : '';
  if (result.count > 0) {
    const paths = result.paths ?? [];
    const onward = paths.length > 0 ? ` To also send them through a connector (a chat, a mail), put these paths in its file or attachment field: ${paths.join(', ')}.` : '';
    const who = result.instead ? ` and that ${result.provider} drew it` : '';
    return {
      observation: `Attached ${result.count} picture(s) drawn by ${result.provider}${standIn}.${words} They go out with your answer by themselves — no links, no image markdown.${onward} In "finish", say in a sentence or two what was drawn${who}.`,
      status: 'ok',
    };
  }
  if (result.limit) {
    return {
      observation: `ERROR: ${result.provider} drew no picture${standIn}: its picture limit looks used up.${words} Do not retry — tell the user, and that they can try again later.`,
      status: 'error',
    };
  }
  return {
    observation: `ERROR: ${result.provider} drew no picture${standIn}.${words} If it refused the content, rewrite the description once; otherwise tell the user what it said. Never describe a picture as drawn.`,
    status: 'error',
  };
}

export async function runDrawImage(
  config: Record<string, string>,
  ctx: DrawContext,
): Promise<{ observation: string; status: 'ok' | 'error' }> {
  const prompt = (config.prompt ?? '').trim();
  if (!prompt) return { observation: 'ERROR: "prompt" is required.', status: 'error' };
  if (!ctx.drawImage) {
    return {
      observation: 'ERROR: Pictures cannot be drawn here. Tell the user you cannot make the picture in this chat — never describe one as drawn.',
      status: 'error',
    };
  }
  if ((ctx.drawCalls ?? 0) >= MAX_DRAW_CALLS_PER_RUN) {
    return { observation: `ERROR: This answer already has the pictures of ${MAX_DRAW_CALLS_PER_RUN} drawings. Finish with them.`, status: 'error' };
  }
  ctx.drawCalls = (ctx.drawCalls ?? 0) + 1;
  const provider = readProvider(config.provider) ?? parseImageRequest(ctx.userWords?.() ?? '')?.provider ?? null;
  try {
    return drawObservation(await withStopSignal(ctx.signal, () => ctx.drawImage!(prompt, provider)));
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    if (ctx.signal?.aborted) throw new FlowAbortError();
    const message = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Agent] draw_image failed: ${message}`);
    return { observation: `ERROR: The picture could not be drawn: ${message}. Tell the user it was not made.`, status: 'error' };
  }
}
