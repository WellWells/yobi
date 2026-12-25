import { ipcMain } from 'electron';
import { productLinkIn, type PricePagePreview } from '../../shared/pricePage';
import { IPC } from '../../shared/types';
import { openProductPage, productPageError } from '../flow/skills/priceProductPage';
import { localizeStepError } from '../flow/userError';
import { sendLog } from '../helpers';
import { getLangCache } from '../i18n';
import { ProductPageError, readProductPage, type OpenPage } from '../priceSearch/productPage';
import { createPreviewSlots } from './previewSlots';

const slots = createPreviewSlots();

const MAX_LINK_CHARS = 2_000;

export async function handlePricePagePreview(event: unknown, raw: unknown, open: OpenPage = openProductPage): Promise<PricePagePreview> {
  const request = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const link = typeof request.link === 'string' ? productLinkIn(request.link.slice(0, MAX_LINK_CHARS)) : null;
  if (!link) return { status: 'cancelled' };
  return slots.run(event, request.slot, async (signal) => {
    try {
      const { store, title, options } = await readProductPage(link, open, signal);
      return { status: 'ok', store, title, options };
    } catch (err) {
      if (signal.aborted) return { status: 'cancelled' };
      sendLog(`🛒 [Flow] Price page preview failed: ${err instanceof Error ? err.message : String(err)}`);
      return { status: 'error', message: localizeStepError(err instanceof ProductPageError ? productPageError(err, false) : err, getLangCache()) };
    }
  });
}

export function registerPricePageHandlers(): void {
  ipcMain.handle(IPC.PRICE_PAGE_PREVIEW, (event, request: unknown) => handlePricePagePreview(event, request));
  ipcMain.handle(IPC.PRICE_PAGE_CANCEL_PREVIEW, (event, slot: unknown) => {
    slots.cancel(event, slot);
    return true;
  });
}
