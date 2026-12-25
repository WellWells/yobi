import type { ActionForm } from '../../../shared/actionForm';
import { sensitiveKinds } from '../../../shared/sensitiveText';
import type { SensitiveKind } from '../../../shared/sensitiveText';
import type { Args, DescribedRow } from './toolContracts';

const SAID: Record<SensitiveKind, { value: string; valueKey: string }> = {
  secret: { value: 'looks like a password, key or token', valueKey: 'agent.mcp.confirm.sensitive.secret' },
  idNumber: { value: 'looks like an ID number', valueKey: 'agent.mcp.confirm.sensitive.idNumber' },
  card: { value: 'looks like a card number', valueKey: 'agent.mcp.confirm.sensitive.card' },
};

function textsOf(value: unknown, into: string[] = []): string[] {
  if (typeof value === 'string') into.push(value);
  else if (Array.isArray(value)) for (const one of value) textsOf(one, into);
  else if (value && typeof value === 'object') for (const one of Object.values(value)) textsOf(one, into);
  return into;
}

export function sensitiveRows(args: Args): DescribedRow[] {
  return sensitiveKinds(textsOf(args).join('\n'))
    .map((kind) => ({ key: 'sensitive' as const, ...SAID[kind] }));
}

export function withSensitiveNotices<T extends Pick<ActionForm, 'notices'>>(form: T, args: Args): T {
  const rows = sensitiveRows(args);
  return rows.length > 0 ? { ...form, notices: [...form.notices ?? [], ...rows] } : form;
}
