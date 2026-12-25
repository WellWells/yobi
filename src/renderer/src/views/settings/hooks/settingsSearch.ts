import { isOffered } from '../../../../../shared/untried';

export type Category =
  | 'accounts' | 'ai' | 'memory' | 'connectors' | 'skills' | 'permissions' | 'phone' | 'bots' | 'general' | 'appearance'
  | 'notifications' | 'links' | 'export' | 'shortcuts' | 'stats' | 'system';

const BOT_ACCOUNT_KEYS = [
  'settings.bot.account', 'settings.bot.defaultModel', 'settings.bot.askTtl',
  'settings.bot.perm.add', 'settings.bot.perm.none', 'settings.bot.perm.owner',
  'settings.bot.perm.pairedHint', 'settings.bot.perm.defaults', 'settings.bot.perm.remove', 'settings.bot.perm.group',
  'settings.bot.perm.limit', 'settings.bot.perm.grant.agent', 'settings.bot.perm.grant.web',
  'settings.bot.perm.grant.download', 'settings.bot.perm.grant.local', 'settings.bot.perm.grant.shell',
  'settings.bot.perm.grant.allConnectors', 'settings.bot.perm.grant.connector',
] as const;

export const TAG_SETS = {
  hotkey: ['settings.hotkey', 'settings.search.alias.hotkey'],
  shortcuts: ['settings.shortcut', 'settings.search.alias.shortcuts'],
  language: ['settings.language', 'settings.search.alias.language'],
  notify: ['settings.notifications', 'settings.search.alias.notify'],
  tray: ['settings.tray', 'settings.search.alias.tray'],
  editor: ['settings.editor', 'settings.search.alias.editor'],
  maps: ['settings.mapsLink', 'settings.search.alias.maps'],
  links: ['settings.linkRecognition', 'settings.search.alias.links'],
  ytdl: ['settings.ytdl', 'ytdl.tools', 'settings.bot.perm.who.downloader', 'settings.search.alias.ytdl'],
  theme: ['settings.theme', 'settings.search.alias.theme'],
  reading: [
    'settings.appearance', 'layout.stacked', 'layout.sideBySide',
    'zoom.in', 'zoom.out', 'zoom.reset', 'reading', 'settings.search.alias.reading',
  ],
  quickExport: ['settings.quickExport', 'settings.search.alias.quickExport'],
  cardStyle: ['settings.cardStyle', 'capture', 'common.background', 'settings.search.alias.cardStyle'],
  shareLink: ['settings.share', 'settings.search.alias.shareLink'],
  timeout: ['settings.responseTimeout', 'settings.search.alias.timeout'],
  prompt: ['settings.prompt', 'settings.search.alias.prompt'],
  youtube: ['settings.youtube.prompt', 'settings.storyStyle', 'settings.search.alias.youtube'],
  mapsPrompt: ['settings.mapsPrompt', 'settings.search.alias.mapsPrompt'],
  modelDefaults: ['settings.modelDefaults', 'settings.search.alias.modelDefaults'],
  memory: ['settings.memory', 'settings.search.alias.memory'],
  accounts: ['settings.accounts', 'settings.modelSources', 'settings.search.alias.accounts'],
  byok: ['settings.byok', 'settings.search.alias.byok'],
  mcp: ['settings.mcp', 'settings.calendars', 'settings.search.alias.mcp', 'settings.search.alias.calendars'],
  skills: ['settings.skills', 'settings.search.alias.skills'],
  agentFiles: ['settings.agentFiles', 'settings.search.alias.agentFiles'],
  agentTools: ['settings.agentTools', 'settings.search.alias.agentTools'],
  trustedCommands: ['settings.trustedCommands', 'settings.search.alias.trustedCommands'],
  trustedConnectors: ['settings.trustedConnectors', 'settings.search.alias.trustedConnectors'],
  agentRules: ['settings.agentRules', 'settings.search.alias.agentRules'],
  knowledge: ['settings.knowledge', 'settings.search.alias.knowledge'],
  bots: ['settings.bot.commands', 'settings.bot.builtin', 'settings.bot.perm.who.command', 'settings.search.alias.bots'],
  telegram: ['settings.telegram', ...BOT_ACCOUNT_KEYS, 'settings.bot.perm.grant.admin', 'settings.search.alias.telegram'],
  line: ['settings.line', ...BOT_ACCOUNT_KEYS, 'settings.bot.perm.grant.admin', 'settings.search.alias.line'],
  discord: ['settings.discord', ...BOT_ACCOUNT_KEYS, 'settings.search.alias.discord'],
  slack: ['settings.slack', ...BOT_ACCOUNT_KEYS, 'settings.search.alias.slack'],
  lineSelf: ['settings.lineSelf', ...BOT_ACCOUNT_KEYS, 'settings.bot.perm.grant.admin', 'settings.search.alias.lineSelf'],
  phone: ['settings.phone', 'settings.api.enabled', 'settings.search.alias.phone'],
  people: ['settings.people', 'settings.search.alias.people'],
  phoneKeys: ['settings.phoneKeys', 'settings.search.alias.phoneKeys'],
  yobiApi: ['settings.api.program', 'settings.api.key', 'settings.search.alias.yobiApi'],
  phoneAdvanced: [
    'settings.api.advanced', 'settings.api.address', 'settings.api.port', 'settings.api.model', 'settings.api.scope',
    'settings.search.alias.phoneAdvanced',
  ],
  stats: ['settings.stats', 'settings.search.alias.stats'],
  config: ['settings.config', 'settings.backup', 'settings.search.alias.config'],
  danger: ['settings.danger', 'settings.reset', 'settings.group.danger', 'settings.search.alias.danger'],
} as const;

export const CATEGORY_TAG_MAP: Record<Category, (keyof typeof TAG_SETS)[]> = {
  accounts: ['modelDefaults', 'accounts', 'byok'],
  ai: ['prompt', 'youtube', 'mapsPrompt', 'timeout'],
  memory: ['memory'],
  connectors: ['knowledge', 'mcp'],
  skills: ['skills'],
  permissions: ['agentFiles', 'agentTools', 'trustedCommands', 'trustedConnectors', 'agentRules'],
  phone: ['phone', 'people', 'phoneKeys', 'yobiApi', 'phoneAdvanced'],
  bots: ['telegram', 'line', 'lineSelf', 'discord', 'slack', 'bots'],
  links: ['ytdl', 'maps', 'links'],
  general: ['language', 'tray', 'editor'],
  appearance: ['theme', 'reading'],
  notifications: ['notify'],
  export: ['quickExport', 'cardStyle', 'shareLink'],
  shortcuts: ['shortcuts', 'hotkey'],
  stats: ['stats'],
  system: ['config', 'danger'],
};

export const CATEGORY_IDS = Object.keys(CATEGORY_TAG_MAP) as Category[];

export const APP_CATEGORIES_START: Category = 'general';

export const DEFAULT_SETTINGS_CATEGORY: Category = 'accounts';

export function ownsKey(prefixes: readonly string[], key: string): boolean {
  return prefixes.some((prefix) => key === prefix || key.startsWith(`${prefix}.`));
}

type Dict = Record<string, string>;

const UNSEARCHED_KEYS: ReadonlySet<string> = new Set(['settings.bot.perm.grant.download.desc']);

const CONNECTOR_CARD = /^settings\.mcp\.catalog\.(.+)\.desc$/;

export function buildHaystacks(dicts: Dict[], groupLabel: (category: Category) => string, showsUntried = false): Map<readonly string[], string> {
  const parts = new Map<readonly string[], string[]>();
  for (const tags of Object.values(TAG_SETS)) parts.set(tags, []);

  for (const dict of dicts) {
    for (const [key, value] of Object.entries(dict)) {
      if (typeof value !== 'string' || UNSEARCHED_KEYS.has(key)) continue;
      if (!isOffered(CONNECTOR_CARD.exec(key)?.[1] ?? '', showsUntried)) continue;
      for (const [tags, values] of parts) {
        if (ownsKey(tags, key)) values.push(value);
      }
    }
  }

  for (const category of CATEGORY_IDS) {
    const label = groupLabel(category);
    for (const name of CATEGORY_TAG_MAP[category]) parts.get(TAG_SETS[name])?.push(label);
  }

  return new Map([...parts].map(([tags, values]) => [tags, values.join('\n').toLowerCase()]));
}
