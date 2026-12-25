export interface MatchableLineAccount {
  id: string;
  kind: 'pc' | 'native';
  email: string;
  label: string;
  name: string;
}

const lower = (s: string): string => s.toLowerCase();

export function matchLineAccounts<A extends MatchableLineAccount>(arg: string, accounts: readonly A[]): A[] {
  const target = arg.trim();
  if (target === '') return [];
  const ways: readonly ((a: A, index: number) => boolean)[] = [
    (_a, i) => String(i + 1) === target,
    (a) => a.kind === 'pc' && (target === 'pc' || target === 'ide'),
    (a) => a.kind === 'native' && a.id === target,
    (a) => a.email !== '' && lower(a.email) === lower(target),
    (a) => a.label !== '' && a.label === target,
    (a) => a.label !== '' && lower(a.label) === lower(target),
    (a) => a.label !== '' && lower(a.label).includes(lower(target)),
    (a) => a.name !== '' && a.name === target,
    (a) => a.name !== '' && lower(a.name) === lower(target),
  ];
  for (const matches of ways) {
    const found = accounts.filter((a, i) => matches(a, i));
    if (found.length > 0) return found;
  }
  return [];
}
