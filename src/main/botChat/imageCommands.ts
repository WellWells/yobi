import { randomBytes } from 'node:crypto';
import { parseImageCommand, type ImageCommand, type ImageOptions } from '../../shared/imageTools';
import { imageErrorText, imageHelpText, imageResultText, processImageFile } from '../convert/imageTools';
import { t } from '../i18n';
import { BOT_MEDIA_MAX_BYTES } from './attachmentPlan';
import { deleteTempAttachments } from './mediaTemp';
import { eitherSignal } from './rateLimit';

const TTL_MS = 5 * 60_000;
const MAX_BATCH = 10;
const MAX_PENDING = 256;

export interface ImageSource {
  load: () => Promise<string>;
  sizeBytes?: number;
  photo?: boolean;
  tempDir?: string;
}

export interface ImageReply {
  text: string;
  files?: string[];
  buttons?: Array<{ label: string; line: string }>;
  undelivered?: () => void;
  signal?: AbortSignal;
}

interface ImageRequest {
  key: string;
  origin?: string;
  replyToRoot?: boolean;
  waitingKey?: string;
  text: string;
  sentAt?: number;
  sources?: ImageSource[];
  missing?: boolean;
  unsupported?: boolean;
  enabled: () => boolean;
  allowed: () => Promise<boolean>;
  signal?: AbortSignal;
  strings: Record<string, string>;
  send: (message: ImageReply) => Promise<void>;
  inTurn?: (signal: AbortSignal, convert: () => Promise<void>) => Promise<void>;
  log: (message: string) => void;
}

interface Batch {
  key: string;
  origin?: string;
  sources: ImageSource[];
  expires: number;
  smaller?: ImageOptions;
}
interface Waiting {
  command: ImageCommand;
  after: number;
  expires: number;
}

export function isBotImageRequest(text: string): boolean {
  return parseImageCommand(text) !== null || /^[/／]image\s+(?:cancel|pick)\b/i.test(text.trim());
}

export class BotImageCommands {
  private readonly batches = new Map<string, Batch>();
  private readonly waiting = new Map<string, Waiting>();
  private readonly running = new Map<AbortController, { key: string; askedAt: number }>();

  clear(key?: string): void {
    for (const [id, batch] of this.batches) if (!key || key === batch.key || key === batch.origin) this.batches.delete(id);
    for (const id of this.waiting.keys()) if (!key || key === id) this.waiting.delete(id);
    for (const [controller, its] of this.running) if (!key || key === its.key) controller.abort();
  }

  stop(theirs: (key: string) => boolean, until = Infinity): boolean {
    let ended = false;
    for (const key of this.waitingScopes().filter(theirs)) {
      if (this.waiting.get(key)!.after > until) continue;
      this.waiting.delete(key);
      ended = true;
    }
    for (const [controller, { key, askedAt }] of this.running) {
      if (!theirs(key) || askedAt > until || controller.signal.aborted) continue;
      controller.abort();
      ended = true;
    }
    return ended;
  }

  private converting(key: string): boolean {
    return [...this.running].some(([controller, its]) => its.key === key && !controller.signal.aborted);
  }

  expects(key: string): boolean {
    return (this.waiting.get(key)?.expires ?? 0) > Date.now();
  }

  waitingScopes(): string[] {
    return [...this.waiting.keys()].filter((key) => this.expects(key));
  }

  private remember<T extends { expires: number }>(map: Map<string, T>, id: string, value: T): void {
    if (map.size >= MAX_PENDING) map.delete(map.keys().next().value!);
    map.set(id, value);
    const expires = value.expires;
    const timer = setTimeout(() => {
      if (map.get(id)?.expires === expires) map.delete(id);
    }, TTL_MS);
    timer.unref?.();
  }

  async handle(req: ImageRequest): Promise<void> {
    const { key, strings } = req;
    const text = req.text.normalize('NFKC').trim().toLowerCase();
    const send = (message: ImageReply, signal = req.signal) => req.send({ ...message, ...(signal ? { signal } : {}) });
    const say = (message: string, signal?: AbortSignal) => send({ text: message }, signal);
    if (!(await req.allowed())) return;
    if (!req.enabled()) {
      this.clear(key);
      return say(imageHelpText('disabled'));
    }
    if (/^[/／]image\s+cancel$/i.test(text)) {
      this.clear(key);
      return say(t(strings, 'bot.chat.image.cancelled'));
    }

    const pick = /^[/／]image pick ([a-f0-9]{20}) (optimized|max|smaller)$/i.exec(text);
    const existing = pick && this.batches.get(pick[1]);
    if (pick && (!existing || existing.key !== key || existing.expires <= Date.now())) return say(imageHelpText('missing'));

    const now = Date.now();
    const waitingKey = req.waitingKey && !this.expects(key) ? req.waitingKey : key;
    const waiting = this.waiting.get(waitingKey);
    const next = !text && waiting && waiting.expires > now && (req.sentAt ?? now) >= waiting.after;
    let command: ImageCommand | null;
    if (pick) {
      const options: ImageOptions | undefined = pick[2] === 'smaller' ? existing?.smaller
        : { preset: pick[2] === 'max' ? 'max' : 'optimized' };
      if (!options) return say(imageHelpText('missing'));
      command = { kind: 'convert', options };
    } else {
      command = text ? parseImageCommand(text) : next ? waiting.command : { kind: 'help' };
    }
    if (!command || command.kind === 'invalid') return say(imageHelpText('invalid'));
    if (command.kind === 'formats') return say(imageHelpText('formats'));
    if (req.unsupported) {
      const help = command.kind === 'help' ? `${imageHelpText('help')}\n` : '';
      return say(`${help}${t(strings, 'flow.error.lineImageFileUnavailable')}`);
    }
    if (!pick && req.missing) return say(imageHelpText('missing'));
    const root = req.replyToRoot && !req.sources?.length
      ? [...this.batches.values()].find((b) => b.origin === key && b.expires > now) : undefined;
    const sources = req.sources ?? root?.sources ?? [];
    if (sources.length > MAX_BATCH) return say(t(strings, 'flow.error.botFileCount', { count: String(MAX_BATCH) }));
    if (!pick && !sources.length) {
      const asked: Waiting = { command, after: req.sentAt ?? now, expires: now + TTL_MS };
      this.remember(this.waiting, key, asked);
      const undelivered = (): void => {
        if (this.waiting.get(key) === asked) this.waiting.delete(key);
      };
      try {
        await send({ text: `${imageHelpText('help')}\n${t(strings, 'bot.chat.image.next')}`, undelivered });
      } catch (err: unknown) {
        undelivered();
        throw err;
      }
      return;
    }
    if (next) this.waiting.delete(waitingKey);
    this.waiting.delete(key);
    const id = pick?.[1] ?? randomBytes(10).toString('hex');
    const batch: Batch = existing ?? { key, origin: req.origin, sources, expires: root?.expires ?? now + TTL_MS };
    if (!existing) this.remember(this.batches, id, batch);
    const buttons = [
      { label: t(strings, 'imageTools.optimized'), line: `/image pick ${id} optimized` },
      { label: t(strings, 'imageTools.max'), line: `/image pick ${id} max` },
    ];
    const warning = batch.sources.some((s) => s.photo) ? `\n${t(strings, 'bot.chat.image.photo')}` : '';
    if (command.kind !== 'convert') return send({ text: `${imageHelpText('choose')}${warning}`, buttons });
    if (!req.inTurn && this.converting(key)) return say(t(strings, 'bot.pace.busy'));
    const controller = new AbortController();
    const signal = eitherSignal(controller.signal, req.signal) ?? controller.signal;
    const { options } = command;
    const convert = async (): Promise<void> => {
      for (const source of batch.sources) {
        if (signal.aborted || !req.enabled() || !(await req.allowed())) return;
        if ((source.sizeBytes ?? 0) > BOT_MEDIA_MAX_BYTES) {
          await say(t(strings, 'bot.chat.image.tooLarge'), signal);
          continue;
        }
        let path = '';
        let sending = false;
        try {
          path = await source.load();
          if (signal.aborted) return;
          const result = await processImageFile(path, options, signal, true);
          if (signal.aborted || !req.enabled() || !(await req.allowed())) return;
          const text = `${imageResultText(result)}${warning}`;
          sending = true;
          if (!result.targetMet) {
            const retry = randomBytes(10).toString('hex');
            const width = Math.max(1, Math.floor(result.width * 0.75));
            const height = Math.max(1, Math.floor(result.height * 0.75));
            this.remember(this.batches, retry, { key, sources: [source], expires: Date.now() + TTL_MS, smaller: { ...options, width, height } });
            await send({ text, buttons: [{ label: t(strings, 'bot.chat.image.smaller'), line: `/image pick ${retry} smaller` }] }, signal);
          } else {
            await send({ text, files: [result.path], buttons }, signal);
          }
        } catch (err) {
          if (signal.aborted) return;
          req.log(`[image] ${sending ? 'delivery' : 'processing'} failed: ${err instanceof Error ? err.message : String(err)}`);
          await say(sending ? t(strings, 'bot.chat.image.sendFailed') : imageErrorText(err), signal);
        } finally {
          if (path) await deleteTempAttachments([path], source.tempDir);
        }
      }
    };
    this.running.set(controller, { key, askedAt: req.sentAt ?? now });
    try {
      await (req.inTurn ? req.inTurn(signal, convert) : convert());
    } finally {
      this.running.delete(controller);
    }
  }
}
