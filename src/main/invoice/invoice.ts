import { claimWindowOf, drawDateOf, periodCode, periodFromCode, ROC_OFFSET, taipeiDate } from './invoicePeriods';
import type { PeriodRef } from './invoicePeriods';
import type { WinningNumbers } from '../../shared/invoiceMatch';
import { FIRST_PRIZES } from '../../shared/widgets/invoice';

export interface InvoiceDraw extends PeriodRef, WinningNumbers {
  period: string;
  label: string;
  drawnAt: string;
  claimFrom: string;
  claimUntil: string;
  otherPrizes: string[];
  link: string;
}

function tagText(block: string, tag: string): string {
  const m = new RegExp(`<${tag}>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</${tag}>`).exec(block);
  return m?.[1].trim() ?? '';
}

function prizeRows(description: string): [string, string[]][] {
  const rows: [string, string[]][] = [];
  for (const m of description.matchAll(/<p>\s*([^：:<]+?)\s*[：:]\s*([^<]*)<\/p>/g)) {
    rows.push([m[1].trim(), m[2].match(/\d+/g) ?? []]);
  }
  return rows;
}

const isFull = (n: string): boolean => /^\d{8}$/.test(n);

function itemPeriod(link: string, title: string): PeriodRef | null {
  const fromLink = /_(\d{5})\/?$/.exec(link);
  if (fromLink) return periodFromCode(fromLink[1]);
  const fromTitle = /(\d{2,3})\s*年\s*(\d{1,2})\s*[~～\-–]\s*\d{1,2}\s*月/.exec(title);
  return fromTitle ? periodFromCode(`${fromTitle[1]}${fromTitle[2].padStart(2, '0')}`) : null;
}

export function parseInvoiceFeed(xml: string): InvoiceDraw[] {
  const draws: InvoiceDraw[] = [];
  for (const item of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = item[1];
    const link = tagText(block, 'link');
    const ref = itemPeriod(link, tagText(block, 'title'));
    if (!ref) continue;
    let special = '';
    let grand = '';
    const first: string[] = [];
    const extraSixth: string[] = [];
    const otherPrizes: string[] = [];
    for (const [label, numbers] of prizeRows(tagText(block, 'description'))) {
      if (label === '特別獎') special = numbers.find(isFull) ?? '';
      else if (label === '特獎') grand = numbers.find(isFull) ?? '';
      else if (label === '頭獎') first.push(...numbers.filter(isFull));
      else if (label === '增開六獎') extraSixth.push(...numbers.filter((n) => /^\d{3}$/.test(n)));
      else otherPrizes.push(label);
    }
    if (!special || !grand || first.length < FIRST_PRIZES) continue;
    const published = Date.parse(tagText(block, 'pubDate'));
    const drawnAt = Number.isFinite(published) ? taipeiDate(new Date(published)) : drawDateOf(ref);
    const claim = claimWindowOf(drawnAt);
    const startMonth = String(ref.startMonth).padStart(2, '0');
    draws.push({
      ...ref,
      period: periodCode(ref),
      label: `${ref.year - ROC_OFFSET}年${startMonth}~${String(ref.startMonth + 1).padStart(2, '0')}月`,
      drawnAt,
      claimFrom: claim.from,
      claimUntil: claim.until,
      special,
      grand,
      first,
      extraSixth,
      otherPrizes,
      link,
    });
  }
  const seen = new Set<string>();
  return draws
    .sort((a, b) => Number(b.period) - Number(a.period))
    .filter((d) => !seen.has(d.period) && seen.add(d.period));
}

export { parseTicketNumbers, type TicketNumber } from '../../shared/invoiceNumbers';
export { matchTicket, PRIZES, type PrizeId, type TicketMatch } from '../../shared/invoiceMatch';
