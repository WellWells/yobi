export interface LineAccountsConfig {
  scope: string;
  bot: Record<string, boolean>;
  usePc?: false;
}

export const LINE_SCOPE_ALL = 'all';

export const DEFAULT_LINE_ACCOUNTS: LineAccountsConfig = { scope: LINE_SCOPE_ALL, bot: {} };

export function botEnabledFor(cfg: LineAccountsConfig, id: string): boolean {
  return cfg.bot[id] ?? id === 'pc';
}

export function pcInUse(cfg: Pick<LineAccountsConfig, 'usePc'> | undefined): boolean {
  return cfg?.usePc !== false;
}

export function normalizeLineAccounts(raw: unknown): LineAccountsConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const scope = typeof obj.scope === 'string' && obj.scope.trim() ? obj.scope.trim() : LINE_SCOPE_ALL;
  const bot: Record<string, boolean> = {};
  if (obj.bot && typeof obj.bot === 'object') {
    for (const [id, on] of Object.entries(obj.bot as Record<string, unknown>)) {
      if (typeof on === 'boolean' && id) bot[id] = on;
    }
  }
  return { scope, bot, ...(obj.usePc === false ? { usePc: false as const } : {}) };
}
