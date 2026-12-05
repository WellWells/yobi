import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyLineSignature(
  rawBody: Buffer,
  channelSecret: string,
  signature: string | undefined,
): boolean {
  if (typeof signature !== 'string' || !signature || !channelSecret) return false;
  try {
    const expected = createHmac('sha256', channelSecret).update(rawBody).digest();
    const given = Buffer.from(signature, 'base64');
    return given.length === expected.length && timingSafeEqual(given, expected);
  } catch {
    return false;
  }
}
