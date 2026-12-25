import { FLOW_VAR_PREFIX } from './flowVariables';
import type { FlowVariable, SkillInstance } from './types';

export type PageStock = 'in' | 'out' | '';

export interface PageOption {
  label: string;
  price: number | null;
  stock: PageStock;
}

export interface PricePageRequest {
  link: string;
  slot: string;
}

export type PricePagePreview =
  | { status: 'cancelled' }
  | { status: 'error'; message: string }
  | { status: 'ok'; store: string; title: string; options: PageOption[] };

const LINK = /https?:\/\/[^\s"'<>，。、（）「」【】]+/i;

export function productLinkIn(text: string): string | null {
  const whole = text.trim();
  const link = /^https?:\/\/\S+$/i.test(whole) ? whole : LINK.exec(whole)?.[0] ?? '';
  return URL.canParse(link) ? link : null;
}

function folded(label: string): string {
  return label.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
}

export function findOption(options: readonly PageOption[], label: string): PageOption | undefined {
  const near = options.filter((option) => folded(option.label) === folded(label));
  return near.find((option) => option.label === label.trim()) ?? (near.length === 1 ? near[0] : undefined);
}

export function money(amount: number): string {
  return `NT$${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

const WHOLE_VARIABLE = new RegExp(`^\\{\\{\\s*${FLOW_VAR_PREFIX}\\.([^}\\s]+)\\s*\\}\\}$`);

function variableIn(value: string | undefined): string | undefined {
  return WHOLE_VARIABLE.exec((value ?? '').trim())?.[1];
}

export function priceQueryFor(steps: readonly SkillInstance[], key: string, variables: readonly FlowVariable[]): string | null {
  const step = steps.find((entry) => entry.type === 'price_search' && variableIn(entry.config.variant) === key);
  if (!step) return null;
  const from = variableIn(step.config.query);
  return from ? variables.find((variable) => variable.key === from)?.value ?? '' : step.config.query ?? '';
}
