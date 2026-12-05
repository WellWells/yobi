interface PostedIds {
  server_message_id?: string;
  text_message?: { server_message_id?: string };
  files?: readonly { server_message_id?: string }[];
}

export const SENT_IDS_KEPT = 2_000;

const sent = new Set<string>();
const inFlight = new Set<Promise<unknown>>();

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

export function rememberSentPlan(plan: PostedIds | null | undefined): void {
  if (!plan) return;
  rememberSentId(plan.server_message_id);
  rememberSentId(plan.text_message?.server_message_id);
  for (const file of plan.files ?? []) rememberSentId(file.server_message_id);
}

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

export function sentThroughLine(messageId: string): boolean {
  return sent.has(messageId);
}

export async function lineSendsSettled(): Promise<void> {
  while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
}

export function resetSentMessages(): void {
  sent.clear();
  inFlight.clear();
}
