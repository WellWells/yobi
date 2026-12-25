import { WEB_CHANNELS, WEB_OWN_EVENTS } from '../../../shared/webChannels';
import type { WebCall, WebEvent, WebFile, WebReply } from '../../../shared/webApp';
import type { ApiTransport } from '../../../preload/api';
import { Refused, Unreachable, post, request } from './webApi';
import { answerHere } from './webLocal';
import { loadAnew, noteFailure, useWebSession } from './webSession';

const SILENCE_MS = 20_000;
const STALE_MS = 7_000;
const HIDDEN_MS = 60_000;
const RETRY_MS = [500, 1_000, 2_000, 4_000, 8_000] as const;

type Listener = Parameters<ApiTransport['on']>[1];
type Done = Exclude<WebReply, { later: true }>;

interface Pending {
  call: WebCall;
  later: boolean;
  settle: (reply: Done) => void;
  fail: (err: Error) => void;
}

const PAGE_CHANNELS: ReadonlySet<string> = new Set(WEB_CHANNELS.page);

const listeners = new Map<string, Set<Listener>>();
const unheard = new Map<string, unknown[][]>();
const pending = new Map<number, Pending>();
let calls = 0;
let at = '';
let stream: AbortController | null = null;
let heardAt = 0;
let tries = 0;
let retryTimer = 0;
let over = false;

let onRefused: (message: string) => void = () => undefined;
let onFiles: (files: WebFile[]) => void = () => undefined;

export function watchReplies(watch: { refused: (message: string) => void; files: (files: WebFile[]) => void }): void {
  onRefused = watch.refused;
  onFiles = watch.files;
}

function tell(channel: string, args: unknown[]): void {
  if (!listeners.get(channel)?.size && WEB_OWN_EVENTS.has(channel)) unheard.set(channel, [...unheard.get(channel) ?? [], args]);
  for (const listener of [...listeners.get(channel) ?? []]) listener({} as Parameters<Listener>[0], ...args);
}

function startOver(): void {
  if (over) return;
  over = true;
  letGo();
  void loadAnew();
}

async function deliver(entry: Pending): Promise<void> {
  if (over) return;
  const { call } = entry;
  try {
    const reply = await post<WebReply>('call', call);
    if (!pending.has(call.id)) return;
    if ('later' in reply) entry.later = true;
    else entry.settle(reply);
  } catch (err: unknown) {
    if (err instanceof Refused && err.code === 'restarted') {
      startOver();
      return;
    }
    if (noteFailure(err)) {
      scheduleConnect();
      return;
    }
    entry.fail(err instanceof Error ? err : new Error(String(err)));
  }
}

function read(line: string): void {
  const event = JSON.parse(line) as WebEvent;
  if ('hello' in event) {
    if (event.reset) { startOver(); return; }
    if (!at) at = event.hello;
    return;
  }
  at = event.at;
  if ('done' in event) pending.get(event.done)?.settle(event.reply);
  else tell(event.event, event.args);
}

function scheduleConnect(): void {
  if (stream || retryTimer || document.hidden) return;
  const wait = RETRY_MS[Math.min(tries, RETRY_MS.length - 1)];
  tries += 1;
  retryTimer = window.setTimeout(() => { retryTimer = 0; void follow(); }, wait);
}

async function follow(): Promise<void> {
  if (stream || over) return;
  window.clearTimeout(retryTimer);
  retryTimer = 0;
  const mine = new AbortController();
  stream = mine;
  let timer = 0;
  const heard = (): void => {
    heardAt = Date.now();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => mine.abort(), SILENCE_MS);
  };
  heard();
  let opened = (): void => undefined;
  const ready = new Promise<void>((resolve) => { opened = resolve; });
  const reading = async (): Promise<void> => {
    try {
      const response = await request(`events?since=${encodeURIComponent(at)}`, { signal: mine.signal });
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      let rest = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new Unreachable();
        heard();
        const lines = (rest + value).split('\n');
        rest = lines.pop() ?? '';
        for (const line of lines) if (line) read(line);
        if (!at) continue;
        tries = 0;
        if (useWebSession.getState().link !== 'on') resend();
        useWebSession.setState({ link: 'on' });
        opened();
      }
    } catch (err: unknown) {
      if (stream !== mine) return;
      stream = null;
      noteFailure(err instanceof Refused ? err : new Unreachable(err instanceof Unreachable && err.proxy));
      if (useWebSession.getState().phase === 'in') scheduleConnect();
    } finally {
      window.clearTimeout(timer);
      opened();
    }
  };
  void reading();
  await ready;
}

function resend(): void {
  for (const entry of pending.values()) if (!entry.later) void deliver(entry);
}

function letGo(): void {
  const mine = stream;
  stream = null;
  mine?.abort();
}

export async function reconnect(): Promise<void> {
  letGo();
  tries = 0;
  await follow();
}

export async function startTransport(): Promise<void> {
  let hiding = 0;
  document.addEventListener('visibilitychange', () => {
    window.clearTimeout(hiding);
    if (document.hidden) hiding = window.setTimeout(letGo, HIDDEN_MS);
    else if (!stream || Date.now() - heardAt > STALE_MS) void reconnect();
  });
  window.addEventListener('online', () => { void reconnect(); });
  while (!at) {
    await follow();
    if (!at) await new Promise((resolve) => setTimeout(resolve, RETRY_MS[1]));
  }
}

async function ask(channel: string, args: unknown[]): Promise<unknown> {
  const pressed = navigator.userActivation?.isActive ?? true;
  calls += 1;
  const id = calls;
  const missing = args.flatMap((arg, index) => (arg === undefined ? [index] : []));
  const call: WebCall = { id, start: at.split('.')[0], channel, args, ...(missing.length ? { missing } : {}) };
  let reply: Done;
  try {
    reply = await new Promise<Done>((settle, fail) => {
      const entry: Pending = { call, later: false, settle, fail };
      pending.set(id, entry);
      void deliver(entry);
    });
  } finally {
    pending.delete(id);
  }
  if ('refused' in reply) {
    if (pressed) onRefused(reply.message);
    throw new Error(reply.message);
  }
  if ('error' in reply) throw new Error(`Error invoking remote method '${channel}': Error: ${reply.error}`);
  if (reply.files?.length) onFiles(reply.files);
  return reply.missing ? undefined : reply.value;
}

export const webTransport: ApiTransport = {
  invoke: (channel: string, ...args: unknown[]) => (PAGE_CHANNELS.has(channel) ? answerHere(channel, args) : ask(channel, args)),
  send: (channel: string, ...args: unknown[]) => {
    const done = PAGE_CHANNELS.has(channel) ? answerHere(channel, args) : ask(channel, args);
    void done.catch(() => undefined);
  },
  on: (channel: string, listener: Listener) => {
    const set = listeners.get(channel) ?? new Set<Listener>();
    listeners.set(channel, set.add(listener));
    const before = unheard.get(channel) ?? [];
    unheard.delete(channel);
    if (before.length) queueMicrotask(() => before.forEach((args) => tell(channel, args)));
  },
  removeListener: (channel: string, listener: Listener) => { listeners.get(channel)?.delete(listener); },
} as ApiTransport;
