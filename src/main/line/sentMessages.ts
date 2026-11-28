/**
 * Every message Yobi posts as the user through LineService (the `/agent` `line_send` tool, the
 * LINE PC bot, a flow's LINE PC Bot step), by LINE's ids, while the app runs: the flows'
 * LINE message source drops them, so a flow never hears what Yobi itself wrote.
 *
 * The sent row can reach LINE PC's database before the send returns its id (the send waits for the
 * row to verify it), so a reader of the user's own rows waits for the sends in flight first
 * (`lineSendsSettled`). Pure: no native driver, so any module may import it.
 */
/** The parts of a send's plan (a text, or files after an optional text) that carry LINE's ids. */
interface PostedIds {
  server_message_id?: string;
  text_message?: { server_message_id?: string };
  files?: readonly { server_message_id?: string }[];
}

/** Enough for hours of sends; the oldest ids go first. */
export const SENT_IDS_KEPT = 2_000;

const sent = new Set<string>();
const inFlight = new Set<Promise<unknown>>();

/**
 * Remembers one id a send's row may carry: the server id it returned, the row the send's check
 * found stored (a send whose native result had no server id), or its client id.
 */
export function rememberSentId(id: string | undefined): void {
  if (!id) return;
  sent.delete(id);
  sent.add(id);
  while (sent.size > SENT_IDS_KEPT) {
    const oldest = sent.values().next().value;
    if (oldest === undefined) break;
    sent.delete(oldest);
  }
}

/** Remembers the ids of what a text send posted (the text, and with files every file sent). */
export function rememberSentPlan(plan: PostedIds | null | undefined): void {
  if (!plan) return;
  rememberSentId(plan.server_message_id);
  rememberSentId(plan.text_message?.server_message_id);
  for (const file of plan.files ?? []) rememberSentId(file.server_message_id);
}

/** Runs a send, keeping it in flight until it settles and remembering what it posted. */
export async function trackLineSend<T extends PostedIds>(send: () => Promise<T>): Promise<T> {
  const running = send();
  inFlight.add(running);
  try {
    const plan = await running;
    rememberSentPlan(plan);
    return plan;
  } finally {
    inFlight.delete(running);
  }
}

/** A message Yobi posted as the user (by LINE's server id). */
export function sentThroughLine(messageId: string): boolean {
  return sent.has(messageId);
}

/** Resolves once every send that has started has settled (failed ones too). */
export async function lineSendsSettled(): Promise<void> {
  while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
}

/** Forgets every id and send in flight. */
export function resetSentMessages(): void {
  sent.clear();
  inFlight.clear();
}
