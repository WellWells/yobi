import { create } from 'zustand';
import type { CheckedReceipt } from '../../../shared/widgets/invoice';

interface InvoiceCheckState {
  receipts: Readonly<Record<string, readonly CheckedReceipt[]>>;
  add: (slot: string, receipts: readonly CheckedReceipt[]) => void;
  clear: (slot: string) => void;
}

export const useInvoiceCheckStore = create<InvoiceCheckState>((set) => ({
  receipts: {},
  add: (slot, added) => set(({ receipts }) => ({
    receipts: { ...receipts, [slot]: [...added, ...(receipts[slot] ?? []).filter((one) => !added.some((now) => now.digits === one.digits))] },
  })),
  clear: (slot) => set(({ receipts: { [slot]: _gone, ...receipts } }) => ({ receipts })),
}));
