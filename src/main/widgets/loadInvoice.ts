import type { InvoiceWidget } from '../../shared/widgets/invoice';
import { clearInvoiceCache, loadInvoiceDraws } from '../invoice/invoiceFeed';
import { invoiceWidget } from '../invoice/invoiceWidget';

const READ_TIMEOUT_MS = 15_000;

export async function loadInvoice(): Promise<InvoiceWidget> {
  clearInvoiceCache();
  return invoiceWidget(await loadInvoiceDraws(READ_TIMEOUT_MS), Date.now());
}
