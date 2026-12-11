import { readCappedBody } from '../net/cappedBody';

export async function readMinistryPage(url: string): Promise<string> {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Ministry of Labor source unavailable (HTTP ${response.status}).`);
  const body = await readCappedBody(response, 2_000_000);
  if (!body) throw new Error('The ministry response exceeded the size limit.');
  return body.toString('utf8').replace(/^\uFEFF/, '');
}

export function requireEventDate(asOf: string): void {
  const date = new Date(asOf);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== asOf ||
      asOf > new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10)) {
    throw new Error('Use a real event date (YYYY-MM-DD), no later than today in Taiwan.');
  }
}
