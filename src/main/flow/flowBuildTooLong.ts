const FLOW_REQUEST_TOO_LONG = 'The flow request is too long for the AI model: shorten it by about';
const TOO_LONG_RE = /^The flow request is too long for the AI model: shorten it by about (\d+) characters$/;

const FLOW_TOO_LONG_TO_REVISE = 'The saved flow is too long for the AI model to revise: it is about';
const TOO_LONG_TO_REVISE_RE = /^The saved flow is too long for the AI model to revise: it is about (\d+) characters over\. A shorter change will not help; the user has to change it in the flow editor or shorten its longest step text$/;

function wholeChars(overChars: number): number {
  return Math.max(1, Math.ceil(overChars));
}

export function flowRequestTooLong(overChars: number): string {
  return `${FLOW_REQUEST_TOO_LONG} ${wholeChars(overChars)} characters`;
}

export function parseFlowRequestTooLong(raw: string): number | null {
  const match = TOO_LONG_RE.exec(raw);
  return match ? Number(match[1]) : null;
}

export function flowTooLongToRevise(overChars: number): string {
  return `${FLOW_TOO_LONG_TO_REVISE} ${wholeChars(overChars)} characters over. A shorter change will not help; the user has to change it in the flow editor or shorten its longest step text`;
}

export function parseFlowTooLongToRevise(raw: string): number | null {
  const match = TOO_LONG_TO_REVISE_RE.exec(raw);
  return match ? Number(match[1]) : null;
}

export function revisionTooLong(overChars: number, change: string): string {
  return overChars < change.trim().length ? flowRequestTooLong(overChars) : flowTooLongToRevise(overChars);
}
