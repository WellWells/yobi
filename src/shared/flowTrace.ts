const MAX_TRACE_NAME_CHARS = 28;

export function flowTraceName(name: string | undefined): string {
  const trimmed = (name ?? '').trim() || 'Flow';
  return trimmed.length > MAX_TRACE_NAME_CHARS ? `${trimmed.slice(0, MAX_TRACE_NAME_CHARS)}…` : trimmed;
}
