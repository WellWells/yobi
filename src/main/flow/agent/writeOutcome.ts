export interface AgentWriteOutcome {
  attempted: number;
  succeeded: number;
  unconfirmed?: number;
}

export const NO_WRITES: AgentWriteOutcome = { attempted: 0, succeeded: 0 };

export function writesAllFailed(writes: AgentWriteOutcome | undefined): boolean {
  return writes !== undefined && writes.attempted > 0 && writes.succeeded === 0 && !writes.unconfirmed;
}

export function withWriteFailureNotice(
  answer: string,
  writes: AgentWriteOutcome | undefined,
  notice: string,
): string {
  if (!writesAllFailed(writes) || !notice.trim()) return answer;
  const trimmed = answer.trimEnd();
  return trimmed.includes(notice) ? trimmed : `${trimmed}\n\n${notice}`;
}
