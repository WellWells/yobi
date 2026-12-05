import { PROVIDER_LABELS, PROVIDER_URLS, isByokTargetUrl } from '../../../../shared/types';
import { isShareLinkFormat } from '../../../../shared/shareFormat';
import { storedMcpAccess } from '../../../../shared/mcpFlowStep';
import type { FlowDefinition, Provider, SkillInstance, SkillType } from '../../../../shared/types';

export type FlowRisk =
  | 'execute'
  | 'system'
  | 'delete';

export type FlowAccess =
  | 'readFiles'
  | 'writeFiles'
  | 'screen'
  | 'clipboard'
  | 'sendData'
  | 'thirdPartyAi'
  | 'lineMessages'
  | 'telegramMessages'
  | 'calendar'
  | 'mail';

export type FlowSetup = 'bot' | 'email' | 'line';

const RISK_BY_SKILL: Partial<Record<SkillType, FlowRisk>> = {
  shell: 'execute',
  run: 'execute',
  js: 'execute',
  browser_js: 'execute',
  power: 'system',
  restart_app: 'system',
  file_delete: 'delete',
};

function riskFor(step: SkillInstance): FlowRisk | undefined {
  if (step.type === 'mcp') return storedMcpAccess(step.config.access) === 'delete' ? 'delete' : undefined;
  return RISK_BY_SKILL[step.type];
}

const ACCESS_BY_SKILL: Partial<Record<SkillType, FlowAccess>> = {
  file_read: 'readFiles',
  file_list: 'readFiles',
  file_write: 'writeFiles',
  file_download: 'writeFiles',
  youtube_download: 'writeFiles',
  sticker_store: 'writeFiles',
  x_media: 'writeFiles',
  capture: 'screen',
  clipboard: 'clipboard',
  http: 'sendData',
  translate: 'sendData',
  bot: 'sendData',
  email_send: 'sendData',
  line_send: 'sendData',
  mcp: 'sendData',
  llm: 'thirdPartyAi',
  research: 'thirdPartyAi',
  line_read: 'lineMessages',
  telegram_read: 'telegramMessages',
  calendar: 'calendar',
  mail_fetch: 'mail',
};

function accessKindsFor(step: SkillInstance): FlowAccess[] {
  if (step.type !== 'share') {
    const kind = ACCESS_BY_SKILL[step.type];
    return kind ? [kind] : [];
  }
  const format = (step.config.format ?? '').trim();
  if (format.includes('{{')) return ['writeFiles', 'sendData'];
  return isShareLinkFormat(format) ? ['sendData'] : ['writeFiles'];
}

export const FLOW_RISKS: readonly FlowRisk[] = ['execute', 'system', 'delete'] as const;
export const FLOW_ACCESS: readonly FlowAccess[] = [
  'readFiles', 'writeFiles', 'screen', 'clipboard', 'sendData', 'thirdPartyAi', 'lineMessages', 'telegramMessages', 'calendar', 'mail',
] as const;

export interface NamedModel {
  url: string;
  label: string;
}

export function llmProviderLabel(
  providerUrl: string | undefined,
  models: readonly NamedModel[] = [],
  byokFallback = '',
): string {
  const url = (providerUrl ?? '').trim();
  if (!url) return '';
  for (const key of Object.keys(PROVIDER_URLS) as Provider[]) {
    if (PROVIDER_URLS[key] === url) return PROVIDER_LABELS[key];
  }
  if (isByokTargetUrl(url)) return models.find((model) => model.url === url)?.label ?? byokFallback;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export interface RiskGroup {
  kind: FlowRisk;
  steps: number[];
}

export interface FlowCapabilities {
  risks: RiskGroup[];
  access: FlowAccess[];
  setup: FlowSetup[];
  hasRisk: boolean;
  watchFolders: string[];
}

export function analyzeFlow(flow: FlowDefinition): FlowCapabilities {
  const riskSteps = new Map<FlowRisk, number[]>();
  const access = new Set<FlowAccess>();
  const setup = new Set<FlowSetup>();

  flow.steps.forEach((step, index) => {
    const risk = riskFor(step);
    if (risk) {
      const list = riskSteps.get(risk) ?? [];
      list.push(index + 1);
      riskSteps.set(risk, list);
    }
    for (const kind of accessKindsFor(step)) access.add(kind);
    if (step.type === 'bot' || step.type === 'telegram_read') setup.add('bot');
    if (step.type === 'email_send' || step.type === 'mail_fetch') setup.add('email');
    if (step.type === 'line_read' || step.type === 'line_send') setup.add('line');
  });

  const watchFolders: string[] = [];
  for (const trigger of [flow.trigger, ...(flow.extraTriggers ?? [])]) {
    if (trigger.type === 'bot') setup.add('bot');
    if (trigger.type === 'file') {
      access.add('readFiles');
      const folder = (trigger.watchFolder ?? '').trim();
      if (folder && !watchFolders.includes(folder)) watchFolders.push(folder);
    }
    if (trigger.type === 'message') {
      access.add(trigger.messagePlatform === 'telegram' ? 'telegramMessages' : 'lineMessages');
      setup.add(trigger.messagePlatform === 'telegram' ? 'bot' : 'line');
    }
  }

  return {
    risks: FLOW_RISKS.filter((kind) => riskSteps.has(kind))
      .map((kind) => ({ kind, steps: riskSteps.get(kind) ?? [] })),
    access: FLOW_ACCESS.filter((kind) => access.has(kind)),
    setup: [...setup],
    hasRisk: riskSteps.size > 0,
    watchFolders,
  };
}

const SUMMARY_KEYS: Partial<Record<SkillType, string[]>> = {
  shell: ['command'],
  run: ['path', 'args'],
  js: ['code'],
  browser_js: ['code'],
  browser: ['url'],
  browser_open: ['url'],
  http: ['method', 'url'],
  rss: ['url'],
  scraper: ['url'],
  search: ['query'],
  research: ['query'],
  gmap_reviews: ['url'],
  line_read: ['chat', 'query'],
  telegram_read: ['chat', 'range'],
  mcp: ['tool', 'arguments'],
  youtube: ['url'],
  youtube_subs: ['channels'],
  youtube_info: ['input'],
  youtube_download: ['url', 'quality'],
  sticker_store: ['input'],
  x_posts: ['accounts'],
  x_thread: ['url'],
  x_trends: ['maxItems'],
  x_media: ['input'],
  ptt_board: ['board', 'keyword'],
  llm: ['prompt'],
  bot: ['message'],
  email_send: ['to', 'subject'],
  line_send: ['message'],
  file_read: ['path'],
  file_write: ['filename', 'folder'],
  share: ['format', 'title'],
  file_delete: ['path'],
  file_download: ['url'],
  file_list: ['directory'],
  notify: ['message'],
  text: ['text'],
  translate: ['to', 'text'],
  power: ['action'],
  clipboard: ['action'],
  stock: ['symbol', 'period'],
  weather: ['location', 'date'],
  air_quality: ['location'],
  calendar: ['range'],
  mail_fetch: ['from', 'keywords'],
  almanac: ['date', 'activity'],
  tw_invoice: ['numbers', 'period'],
  app_store: ['query', 'store', 'country'],
  price_search: ['query', 'exclude', 'minPrice', 'maxPrice'],
  loop: ['input'],
  if: ['left', 'operator', 'right'],
  on_change: ['value'],
  delay: ['delayMs'],
  comment: ['note'],
};

const CODE_SKILLS: ReadonlySet<SkillType> = new Set<SkillType>(['shell', 'run', 'js', 'browser_js']);

const TARGET_SUMMARY_SKILLS: ReadonlySet<SkillType> = new Set<SkillType>([
  'browser', 'browser_open', 'http', 'rss', 'scraper', 'gmap_reviews', 'youtube', 'x_thread', 'x_media',
  'youtube_download', 'sticker_store', 'file_download', 'file_read', 'file_delete', 'file_list', 'file_write',
]);

const JSON_START = /^\s*(?:\[\s*[[{"\d\]-]|\{\s*["}])/;
const JSON_END = /[\]}]\s*$/;

export function isCodeSummary(type: SkillType): boolean {
  return CODE_SKILLS.has(type) || TARGET_SUMMARY_SKILLS.has(type);
}

export function isCodeOutput(type: SkillType, output: string): boolean {
  if (CODE_SKILLS.has(type)) return true;
  if (/^\s*</.test(output)) return true;
  return JSON_START.test(output) && JSON_END.test(output);
}

export function summarizeStep(type: SkillType, config: Record<string, string>): string {
  const keys = SUMMARY_KEYS[type] ?? Object.keys(config).slice(0, 1);
  const parts = keys
    .map((key) => (config[key] ?? '').trim())
    .filter(Boolean);
  return parts.join(' ').replace(/\s+/g, ' ');
}
