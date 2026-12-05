import type { RawMessage } from './mailBackend';
import { formatAddresses } from './mailMessage';
import type { LocalTerms } from './mailQuery';

export const LOCAL_SCAN_MAX = 300;
export const LOCAL_BODY_SCAN_MAX = 40;

function contains(haystack: string, needle: string): boolean {
  return haystack.normalize('NFKC').toLowerCase().includes(needle.normalize('NFKC').toLowerCase());
}

export function matchHeaders(message: RawMessage, terms: LocalTerms): boolean | string[] {
  const from = formatAddresses(message.from);
  const to = formatAddresses(message.to);
  const subject = message.subject ?? '';
  if (!terms.from.every((term) => contains(from, term))) return false;
  if (!terms.to.every((term) => contains(to, term))) return false;
  if (!terms.subject.every((term) => contains(subject, term))) return false;
  const headerText = `${from}\n${to}\n${subject}`;
  const rest = terms.words.filter((word) => !contains(headerText, word));
  return rest.length === 0 ? true : rest;
}

export function bodyMatches(text: string, words: readonly string[]): boolean {
  return words.every((word) => contains(text, word));
}

export async function localSearch(
  candidates: readonly RawMessage[],
  terms: LocalTerms,
  bodyText: (uid: number) => Promise<string>,
): Promise<{ uids: number[]; complete: boolean }> {
  const uids: number[] = [];
  let bodiesRead = 0;
  let complete = true;
  for (const message of candidates) {
    const headers = matchHeaders(message, terms);
    if (headers === false) continue;
    if (headers === true) {
      uids.push(message.uid);
      continue;
    }
    if (bodiesRead >= LOCAL_BODY_SCAN_MAX) {
      complete = false;
      continue;
    }
    bodiesRead++;
    if (bodyMatches(await bodyText(message.uid).catch(() => ''), headers)) uids.push(message.uid);
  }
  return { uids, complete };
}
