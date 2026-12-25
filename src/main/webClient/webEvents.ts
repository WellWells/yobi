import { randomBytes } from 'node:crypto';
import { WEB_EVENTS } from '../../shared/webChannels';
import { IPC } from '../../shared/types';
import type { WebEvent, WebReply } from '../../shared/webApp';

const KEPT_MAX = 4_000;
const KEPT_CHARS = 12_000_000;
const IDLE_MS = 2 * 60 * 60_000;

interface To {
  keyId: string;
  page?: string;
}

interface Line {
  seq: number;
  text: string;
  to?: To;
}

interface Follower extends Required<To> {
  ownOnly?: true;
  write: (line: string) => void;
  end: () => void;
}

const newStart = (): string => randomBytes(6).toString('base64url');

export class WebEvents {
  start = newStart();
  private seq = 0;
  private kept: Line[] = [];
  private chars = 0;
  private readonly followers = new Set<Follower>();
  private readonly standing = new Map<string, { to: To; channel: string; args: unknown[] }>();
  private lastFollowed = 0;

  constructor(private readonly now: () => number = Date.now) {}

  publish(channel: string, args: unknown[]): void {
    if (!WEB_EVENTS.has(channel) || !this.wanted()) return;
    this.add((at) => ({ at, event: channel, args }), undefined, channel !== IPC.LOG);
  }

  send(keyId: string, channel: string, args: unknown[], keep?: string): void {
    if (keep) this.standing.set(keep, { to: { keyId }, channel, args });
    if (this.wanted()) this.add((at) => ({ at, event: channel, args }), { keyId });
  }

  sendPage(to: Required<To>, channel: string, args: unknown[]): void {
    if (this.wanted()) this.add((at) => ({ at, event: channel, args }), to);
  }

  forget(keep: string): void {
    this.standing.delete(keep);
  }

  reply(to: Required<To>, done: number, reply: Exclude<WebReply, { later: true }>): void {
    if (this.wanted()) this.add((at) => ({ at, done, reply }), to);
  }

  startOver(): void {
    this.kept = [];
    this.chars = 0;
    this.start = newStart();
    const line = `${JSON.stringify({ hello: this.where(), reset: true } satisfies WebEvent)}\n`;
    for (const follower of this.followers) {
      follower.write(line);
      follower.end();
    }
    this.followers.clear();
  }

  startOverFor(keyId: string): void {
    const line = `${JSON.stringify({ hello: this.where(), reset: true } satisfies WebEvent)}\n`;
    for (const follower of [...this.followers]) {
      if (follower.keyId !== keyId) continue;
      this.followers.delete(follower);
      follower.write(line);
      follower.end();
    }
  }

  where(): string {
    return `${this.start}.${this.seq}`;
  }

  follow(follower: Follower, since: string, theirs = true): () => void {
    this.lastFollowed = this.now();
    const [start, at] = since.split('.');
    const from = Number(at);
    const first = this.kept[0]?.seq ?? this.seq + 1;
    const fresh = since === '';
    const missed = !theirs || (!fresh && (start !== this.start || !Number.isInteger(from) || from > this.seq || from < first - 1));
    follower.write(`${JSON.stringify({ hello: this.where(), ...(missed ? { reset: true } : {}) } satisfies WebEvent)}\n`);
    if (missed) {
      follower.end();
      return () => undefined;
    }
    if (fresh) {
      for (const { to, channel, args } of this.standing.values()) {
        if (to.keyId !== follower.keyId) continue;
        follower.write(`${JSON.stringify({ at: this.where(), event: channel, args } satisfies WebEvent)}\n`);
      }
    } else {
      for (const line of this.kept) if (line.seq > from && isFor(line.to, follower)) follower.write(line.text);
    }
    this.followers.add(follower);
    return () => {
      this.followers.delete(follower);
      this.lastFollowed = this.now();
    };
  }

  drop(keyId: string): void {
    for (const [keep, { to }] of this.standing) if (to.keyId === keyId) this.standing.delete(keep);
    for (const follower of this.followers) if (follower.keyId === keyId) follower.end();
  }

  private wanted(): boolean {
    if (this.followers.size > 0) return true;
    if (this.lastFollowed && this.now() - this.lastFollowed < IDLE_MS) return true;
    this.kept = [];
    this.chars = 0;
    this.seq += 1;
    return false;
  }

  private add(made: (at: string) => WebEvent, to?: To, keep = true): void {
    if (keep) this.seq += 1;
    const text = `${JSON.stringify(made(this.where()))}\n`;
    if (keep) {
      this.kept.push({ seq: this.seq, text, ...(to ? { to } : {}) });
      this.chars += text.length;
      while (this.kept.length > 1 && (this.kept.length > KEPT_MAX || this.chars > KEPT_CHARS)) {
        this.chars -= this.kept.shift()?.text.length ?? 0;
      }
    }
    for (const follower of this.followers) if (isFor(to, follower)) follower.write(text);
  }
}

function isFor(to: To | undefined, { keyId, page, ownOnly }: Follower): boolean {
  if (!to) return !ownOnly;
  return to.keyId === keyId && (to.page === undefined || to.page === page);
}
