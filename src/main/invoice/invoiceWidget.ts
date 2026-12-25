import { INVOICE_OTHER_PRIZES_MAX, INVOICE_PERIODS_MAX, INVOICE_PRIZE_NAME_MAX, type InvoiceWidget } from '../../shared/widgets/invoice';
import type { InvoiceDraw } from './invoice';

export function invoiceWidget(draws: readonly InvoiceDraw[], readAt: number, open?: string): InvoiceWidget {
  const w = draws.slice(0, INVOICE_PERIODS_MAX).map((draw) => ({
    p: draw.period, d: draw.drawnAt, c: [draw.claimFrom, draw.claimUntil] as [string, string],
    special: draw.special, grand: draw.grand, first: [...draw.first], extraSixth: [...draw.extraSixth],
    ...(draw.otherPrizes.length > 0 ? { o: draw.otherPrizes.slice(0, INVOICE_OTHER_PRIZES_MAX).map((name) => name.slice(0, INVOICE_PRIZE_NAME_MAX)) } : {}),
  }));
  return { k: 'invoice', v: 1, q: { k: 'invoice' }, r: readAt, i: Math.max(0, w.findIndex((one) => one.p === open)), w };
}
