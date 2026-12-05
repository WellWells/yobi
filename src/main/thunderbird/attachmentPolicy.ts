export type AttachmentPathGuard = (raw: string) => Promise<{ path: string } | { denied: string }>;

export type CallVerdict = { args: Record<string, unknown> } | { denied: string };

export async function applyAttachmentPolicy(
  args: Record<string, unknown>,
  guard: AttachmentPathGuard,
  key = 'attachments',
): Promise<CallVerdict> {
  const list = args[key];
  if (!Array.isArray(list)) return { args };
  const checked: unknown[] = [];
  for (const entry of list) {
    if (typeof entry !== 'string') {
      checked.push(entry);
      continue;
    }
    const verdict = await guard(entry);
    if ('denied' in verdict) return verdict;
    checked.push(verdict.path);
  }
  return { args: { ...args, [key]: checked } };
}
