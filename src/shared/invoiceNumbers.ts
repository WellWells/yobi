export interface TicketNumber {
  display: string;
  digits: string;
}

export const MAX_TICKET_NUMBERS = 200;

export function parseTicketNumbers(raw: string): { numbers: TicketNumber[]; bad: string[] } {
  const text = raw.normalize('NFKC').toUpperCase();
  const numbers: TicketNumber[] = [];
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(/(?:(?<![A-Z])([A-Z]{2})\s*[-–—]?\s*)?(\d+)/g)) {
    const [whole, track, digits] = m;
    if (digits.length < 3 || digits.length > 8 || (track && digits.length !== 8)) {
      bad.push(whole.trim());
      continue;
    }
    const display = track ? `${track}-${digits}` : digits;
    if (seen.has(digits)) continue;
    seen.add(digits);
    numbers.push({ display, digits });
  }
  return { numbers: numbers.slice(0, MAX_TICKET_NUMBERS), bad };
}

export function ticketNumbersRefusal(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('{{')) return null;
  const { numbers, bad } = parseTicketNumbers(trimmed);
  if (bad.length > 0) return bad.join(', ');
  return numbers.length === 0 ? trimmed : null;
}
