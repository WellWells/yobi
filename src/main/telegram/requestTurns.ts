import { botRunKey } from '../botChat/activeRuns';
import { BURST_HOLD_MAX_MS } from '../botChat/messageBurst';

interface TelegramAsk {
  update?: object;
  chat?: { id: number };
  from?: { id: number };
}

export function workKeyOf({ chat, from }: TelegramAsk): string {
  return botRunKey('telegram', String(chat?.id ?? 0), String(from?.id ?? 0));
}

const beingRead = new WeakMap<object, () => void>();

export async function untilWorkBegins(
  ctx: { update: object },
  next: () => Promise<void>,
  onLateError: (err: unknown) => void,
): Promise<void> {
  let began = false;
  const working = new Promise<void>((resolve) => {
    beingRead.set(ctx.update, () => {
      began = true;
      resolve();
    });
  });
  const handled = next();
  await Promise.race([handled, working]);
  if (began) handled.catch(onLateError);
}

function workBegan({ update }: TelegramAsk): void {
  if (update) beingRead.get(update)?.();
}

interface Turn {
  since: number;
  over: Promise<void>;
}

const turns = new Map<string, Turn>();

type TurnKind = 'run' | 'media' | 'image';

export interface Place {
  start: (work: () => Promise<void>) => Promise<void>;
  leave: () => void;
}

export function takePlace(ctx: TelegramAsk, kind: TurnKind, signal: AbortSignal): Place {
  const key = `${kind}:${workKeyOf(ctx)}`;
  let last = turns.get(key);
  let pass = (): void => {};
  const turn: Turn = { since: Date.now(), over: new Promise((resolve) => { pass = resolve; }) };
  const over = (): void => {
    if (turns.get(key) === turn) turns.delete(key);
    pass();
  };
  const leave = (): void => {
    signal.removeEventListener('abort', leave);
    if (last) void untilOver(last).then(over);
    else over();
  };
  turns.set(key, turn);
  signal.addEventListener('abort', leave, { once: true });
  return {
    leave,
    start: async (work) => {
      try {
        if (last) {
          workBegan(ctx);
          await untilOver(last);
          last = undefined;
          turn.since = Date.now();
        }
        if (signal.aborted) return;
        const going = work();
        workBegan(ctx);
        await going;
      } finally {
        leave();
      }
    },
  };
}

export function inTurn(ctx: TelegramAsk, kind: TurnKind, signal: AbortSignal, start: () => Promise<void>): Promise<void> {
  return takePlace(ctx, kind, signal).start(start);
}

async function untilOver(turn: Turn): Promise<void> {
  let passed = false;
  const over = turn.over.then(() => { passed = true; });
  const left = (): number => turn.since + BURST_HOLD_MAX_MS - Date.now();
  while (!passed && left() > 0) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([over, new Promise<void>((resolve) => { timer = setTimeout(resolve, left()); })]);
    clearTimeout(timer);
  }
}
