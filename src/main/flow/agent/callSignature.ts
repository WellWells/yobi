import { createHash } from 'node:crypto';

export function callSignature(tool: string, config: Record<string, string>): string {
  const parts = Object.entries(config)
    .map(([key, value]) => [key, (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()] as const)
    .filter(([, value]) => value !== '')
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => `${key}=${value}`);
  return JSON.stringify([tool.toLowerCase(), ...parts]);
}

export function callKey(tool: string, config: Record<string, string>): string {
  return createHash('sha256').update(callSignature(tool, config)).digest('hex').slice(0, 12);
}

function inKeyOrder(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inKeyOrder);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, inner]) => [key, inKeyOrder(inner)]));
}

export function changeSignature(serverId: string, tool: string, args: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify([serverId, tool, inKeyOrder(args)])).digest('hex');
}
