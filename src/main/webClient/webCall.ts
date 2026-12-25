import { webChannelRule } from '../../shared/webChannels';
import type { WebCall, WebFile, WebRefusal, WebReply } from '../../shared/webApp';
import type { YobiApiKey } from '../../shared/yobiApi';
import { RefusedRequest } from '../yobiApi/apiHttp';
import { recordedHandler } from './ipcRecorder';
import type { IpcHandler } from './ipcRecorder';
import { asWebCaller } from './webCaller';
import type { WebEvents } from './webEvents';
import type { WebFiles } from './webFiles';
import { guardCall } from './webGuards';
import type { GuardDeps } from './webGuards';

const HOLD_MS = 4_000;
const KEEP_MS = 10 * 60_000;
const KEEP_MAX = 200;
const PAGE_AWAY_MS = 24 * 60 * 60_000;
const PAGES_PER_KEY = 200;
const GONE_MAX = 10_000;

export type WebDone = Exclude<WebReply, { later: true }>;

interface Page {
  keyId: string;
  sender: { id: number };
  latest: number;
  made: Set<number>;
  replies: Map<number, Promise<WebDone>>;
  seenAt: number;
}

export interface WebCallDeps extends GuardDeps {
  events: WebEvents;
  files: WebFiles;
  say: (key: string) => string;
  log: (message: string) => void;
  handler?: (channel: string) => IpcHandler | undefined;
  member: (channel: string, key: YobiApiKey) => ((args: readonly unknown[]) => unknown) | undefined;
  known: (keyId: string) => boolean;
  restoring: () => Promise<void> | null;
  holdMs?: number;
}

const REFUSALS: Readonly<Record<WebRefusal, string>> = {
  here: 'web.refused.here',
  plain: 'web.refused.plain',
  too_many: 'api.say.tooMany',
  file: 'web.refused.file',
};

export class WebCalls {
  private readonly pages = new Map<string, Page>();
  private readonly gone = new Map<string, Set<string>>();
  private pagesMade = 0;

  constructor(private readonly deps: WebCallDeps) {}

  async run(call: WebCall, key: YobiApiKey, pageId: string, nearby = false): Promise<WebReply> {
    const { events, holdMs } = this.deps;
    await this.deps.restoring();
    if (!this.deps.known(key.id)) throw new RefusedRequest(401, 'invalid_key');
    if (call.start !== events.start) throw new RefusedRequest(409, 'restarted');
    const page = this.page(pageId, key.id);
    let work = page.replies.get(call.id);
    if (!work) {
      if (page.made.has(call.id) || call.id <= page.latest - KEEP_MAX) throw new RefusedRequest(409, 'restarted');
      page.latest = Math.max(page.latest, call.id);
      page.made.add(call.id);
      work = key.access === 'full' ? this.answer(call, key, { id: pageId, sender: page.sender }, nearby) : this.answerMember(call, key);
      page.replies.set(call.id, work);
      void work.then(() => {
        setTimeout(() => page.replies.delete(call.id), KEEP_MS).unref();
      });
      for (const old of page.made) {
        if (old > page.latest - KEEP_MAX) continue;
        page.made.delete(old);
        page.replies.delete(old);
      }
    }
    let timer: NodeJS.Timeout | undefined;
    const patience = new Promise<null>((resolve) => { timer = setTimeout(resolve, holdMs ?? HOLD_MS, null); });
    const reply = await Promise.race([work, patience]);
    clearTimeout(timer);
    if (reply) return reply;
    void work.then((done) => events.reply({ keyId: key.id, page: pageId }, call.id, done));
    return { later: true };
  }

  isPageOf(id: string, keyId: string): boolean {
    const owner = this.pages.get(id)?.keyId;
    return (owner === undefined || owner === keyId) && ![...this.gone.values()].some((ids) => ids.has(id));
  }

  private page(id: string, keyId: string): Page {
    const now = Date.now();
    if (!this.isPageOf(id, keyId)) throw new RefusedRequest(409, 'restarted');
    let page = this.pages.get(id);
    if (!page) {
      const mine: string[] = [];
      for (const [other, { seenAt, keyId: owner }] of this.pages) {
        if (now - seenAt > PAGE_AWAY_MS) this.forgetPage(other, owner);
        else if (owner === keyId) mine.push(other);
      }
      for (const other of mine.slice(0, Math.max(0, mine.length - PAGES_PER_KEY + 1))) this.forgetPage(other, keyId);
      this.pagesMade += 1;
      page = { keyId, sender: { id: -this.pagesMade }, latest: 0, made: new Set(), replies: new Map(), seenAt: now };
    }
    page.seenAt = now;
    this.pages.delete(id);
    this.pages.set(id, page);
    return page;
  }

  private forgetPage(id: string, keyId: string): void {
    this.pages.get(id)?.replies.clear();
    this.pages.delete(id);
    const ids = this.gone.get(keyId) ?? new Set<string>();
    this.gone.set(keyId, ids.add(id));
    const [oldest] = ids;
    if (ids.size > GONE_MAX) ids.delete(oldest);
  }

  private async answerMember({ channel, args }: WebCall, key: YobiApiKey): Promise<WebDone> {
    const { say, log, member } = this.deps;
    const handler = member(channel, key);
    if (!handler) return { refused: 'here', message: say(REFUSALS.here) };
    try {
      const value = await handler(args);
      return { value, ...(value === undefined ? { missing: true } : {}) };
    } catch (err: unknown) {
      log(`⚠️ [web] ${channel}: ${err instanceof Error ? err.message : String(err)}`);
      return { error: say('web.member.failed') };
    }
  }

  private async answer({ channel, args, missing }: WebCall, key: YobiApiKey, { id: page, sender }: { id: string; sender: Page['sender'] }, nearby: boolean): Promise<WebDone> {
    const refuse = (refused: WebRefusal): WebDone => ({ refused, message: this.deps.say(REFUSALS[refused]) });
    const rule = webChannelRule(channel);
    const handler = (this.deps.handler ?? recordedHandler)(channel);
    if (rule === 'here' || rule === 'page' || !handler) return refuse('here');
    const given = args.map((arg, index) => (missing?.includes(index) ? undefined : arg));
    const placed: string[] = [];
    try {
      const verdict = rule === 'guard' ? await guardCall(channel, given, key.id, this.deps) : { args: given };
      if ('refused' in verdict) return refuse(verdict.refused);
      if (!this.deps.known(key.id)) return refuse('here');
      const caller = {
        keyId: key.id,
        device: key.name,
        nearby,
        saveAs: async (suggested: string): Promise<string> => {
          const file = await this.deps.files.place(suggested);
          placed.push(file);
          return file;
        },
        send: (event: string, sent: unknown[], keep?: string) => this.deps.events.send(key.id, event, sent, keep),
        forget: (keep: string) => this.deps.events.forget(keep),
        toPage: (event: string, sent: unknown[]) => this.deps.events.sendPage({ keyId: key.id, page }, event, sent),
      };
      const value = await asWebCaller(caller, async () => handler({ sender }, ...verdict.args));
      const files: WebFile[] = placed.length ? await this.deps.files.offer(key.id, placed) : [];
      const shown = 'after' in verdict && verdict.after ? verdict.after(value) : value;
      return { value: shown, ...(shown === undefined ? { missing: true } : {}), ...(files.length ? { files } : {}) };
    } catch (err: unknown) {
      this.deps.log(`⚠️ [web] ${channel}: ${err instanceof Error ? err.message : String(err)}`);
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }
}
