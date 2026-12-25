interface UsageWindow { minutes?: unknown; model?: unknown; usedPercent?: unknown; resetsAt?: unknown }
interface UsageAccount { number?: unknown; alias?: unknown; email?: unknown; plan?: unknown; active?: unknown; status?: unknown; error?: unknown; observedAt?: unknown; windows?: UsageWindow[] }
interface UsageProvider { provider?: unknown; error?: unknown; accounts?: UsageAccount[] }

const PROVIDER_NAMES: Readonly<Record<string, string>> = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' };
const SHORT_NAMES: Readonly<Record<string, string>> = { 'Google AI Pro': 'AI Pro', 'Antigravity Starter Quota': 'Starter', 'Claude and GPT': 'Claude/GPT' };
const DAY_MINUTES = 1_440;

function shortName(value: unknown, max = 64): string {
  const name = typeof value === 'string' && value.length <= max && /^[\p{L}\p{N}._%+ -]+$/u.test(value) ? value.trim() : '';
  return SHORT_NAMES[name] ?? name;
}

function because(code: unknown): string {
  return typeof code === 'string' && /^[a-z]+(?:_[a-z]+)*$/.test(code) && !['ok', 'stale', 'no_data'].includes(code) ? `, ${code.replaceAll('_', ' ')}` : '';
}

function timeOf(value: unknown): Date | null {
  const at = new Date(typeof value === 'string' ? value : Number.NaN);
  return Number.isNaN(at.getTime()) ? null : at;
}

const two = (value: number): string => String(value).padStart(2, '0');
const dayOf = (at: Date): string => `${two(at.getMonth() + 1)}/${two(at.getDate())}`;
const timeOfDay = (at: Date): string => `${two(at.getHours())}:${two(at.getMinutes())}`;

function clock(at: Date, now: Date): string {
  return `${at.toDateString() === now.toDateString() ? 'today' : dayOf(at)} ${timeOfDay(at)}`;
}

function utcOffset(now: Date): string {
  const minutes = -now.getTimezoneOffset();
  const rest = Math.abs(minutes) % 60;
  return `UTC${minutes < 0 ? '-' : '+'}${Math.floor(Math.abs(minutes) / 60)}${rest ? `:${two(rest)}` : ''}`;
}

function scope({ minutes, model }: UsageWindow): string {
  const whose = shortName(model);
  const length = typeof minutes !== 'number' || minutes <= 0 ? 'limit'
    : minutes === 7 * DAY_MINUTES ? 'weekly'
      : minutes % DAY_MINUTES === 0 ? `${minutes / DAY_MINUTES}d`
        : minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}min`;
  return whose ? `${whose} ${length}` : length;
}

function limitLine(window: UsageWindow, now: Date, readNow: boolean): string {
  const resets = timeOf(window.resetsAt);
  if (!readNow && resets && resets <= now) return `${scope(window)} unknown (started over ${clock(resets, now)})`;
  const used = typeof window.usedPercent !== 'number' ? 'unknown' : `${window.usedPercent}%${window.usedPercent === 100 ? ' used up' : ''}`;
  return `${scope(window)} ${used}${resets ? ` (${clock(resets, now)})` : ''}`;
}

function branches(lines: string[]): string[] {
  return lines.map((line, index) => `   ${index === lines.length - 1 ? '└' : '├'} ${line}`);
}

function accountLines(account: UsageAccount, now: Date): string[] {
  const name = [account.alias, account.email].map((value) => shortName(typeof value === 'string' ? value.replace(/@.*$/s, '') : '')).find(Boolean);
  const plan = shortName(account.plan, 40);
  const heading = [typeof account.number === 'number' ? `#${account.number}` : '', name ?? '', plan ? `(${plan})` : ''].filter(Boolean).join(' ');
  const windows = Array.isArray(account.windows) ? account.windows : [];
  const readNow = account.status === 'ok';
  const why = because(account.error ?? account.status);
  const read = timeOf(account.observedAt);
  return [
    `${account.active === true ? '🟢' : '⚪'} ${heading}`,
    ...branches([
      ...windows.map((window) => limitLine(window, now, readNow)),
      ...(windows.length === 0 ? [`no figures${why}`] : readNow ? [] : [`last read ${read ? clock(read, now) : 'some time ago'}${why}`]),
    ]),
  ];
}

export function aiUsageReport(json: string, now: Date): string | null {
  let status: { schemaVersion?: unknown; providers?: UsageProvider[] };
  try {
    status = JSON.parse(json) as typeof status;
  } catch {
    return null;
  }
  if (status?.schemaVersion !== 1 || !Array.isArray(status.providers)) return null;
  const sections = status.providers.flatMap((provider) => {
    const name = typeof provider.provider === 'string' ? PROVIDER_NAMES[provider.provider] ?? shortName(provider.provider) : '';
    const accounts = Array.isArray(provider.accounts) ? provider.accounts : [];
    if (!name || (accounts.length === 0 && !provider.error)) return [];
    return ['', `【${name}】`, ...(provider.error ? branches([`could not be read${because(provider.error)}`]) : []), ...accounts.flatMap((account) => accountLines(account, now))];
  });
  if (sections.length === 0) return '';
  return ['```text', `AgentSwap (${utcOffset(now)})`, 'Used so far | 🟢 active ⚪ others', ...sections, '', `checked ${dayOf(now)} ${timeOfDay(now)}`, '```'].join('\n');
}
