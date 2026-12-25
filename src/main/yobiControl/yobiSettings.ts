import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { BotPlatform } from '../../shared/types';
import type { DescribedRow } from '../flow/agent/toolContracts';
import { ToolError } from '../mcp/inProcessServer';
import { ALSO_NAMED } from '../mcp/schemaAliases';

export const SETTING_SECTIONS = [
  'models', 'answers', 'memory', 'connectors', 'bots', 'general', 'appearance', 'notifications', 'links', 'export', 'shortcuts', 'statistics',
] as const;
export type SettingSection = (typeof SETTING_SECTIONS)[number];

export type SettingKind = 'boolean' | 'choice' | 'number' | 'text' | 'list';

export interface SettingCaller {
  bot?: BotPlatform;
  phone?: true;
}

export interface SettingSpec {
  id: string;
  section: SettingSection;
  about: string;
  kind: SettingKind;
  choices?: () => readonly string[];
  min?: number;
  max?: number;
  maxLength?: number;
  read: () => unknown;
  check?: (value: never, caller: SettingCaller) => string | null;
  sideEffect?: (value: never) => DescribedRow | null;
  write: (value: never) => void | string | Promise<void | string>;
}

const DEFAULT_TEXT_MAX = 4_000;
const TRUE_WORDS = new Set(['true', 'on', 'yes', '1', 'enable', 'enabled', '開', '开', '開啟', '开启']);
const FALSE_WORDS = new Set(['false', 'off', 'no', '0', 'disable', 'disabled', '關', '关', '關閉', '关闭']);

export const SETTINGS_NOT_HERE = 'Not here, the user changes them in Settings: API keys, bot tokens and other secrets, sign-ins (and the browser Netflix is read in), '
  + 'bot pairing and who may use what (group use too), turning the LINE PC bot on (turning it off is bots.line_pc), clearing the memory, mail and calendar accounts, MCP servers, per-command keyboard shortcuts, '
  + 'the external editor\'s own command line, the share server address, programs /agent may run, which files and computer tools /agent may use, knowledge base folders, backups and factory reset. '
  + 'Default models are set with yobi_set_model, agent skills with yobi_set_skills_enabled.';

export const YOBI_SETTINGS_TOOLS: Tool[] = [
  {
    name: 'yobi_get_settings',
    description: 'Yobi\'s settings as the Settings page has them (answer style and custom instructions, memory on/off, the Telegram, LINE, LINE PC, Discord and Slack bots on/off, language, theme, notifications, links, export, hotkeys, connectors on/off…): each with its id, current value and allowed values.',
    inputSchema: {
      type: 'object',
      properties: {
        section: { type: 'string', enum: [...SETTING_SECTIONS], description: 'Only this part of Settings', [ALSO_NAMED]: ['category', 'page'] },
        query: { type: 'string', description: 'Words in the id or description', [ALSO_NAMED]: ['search', 'keyword', 'name'] },
      },
    },
    annotations: { title: 'Read settings', readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  },
  {
    name: 'yobi_set_settings',
    description: 'Change Yobi settings by id (from yobi_get_settings), its bots and memory on/off among them: changes = {"<id>": value, …}, or id + value for one. The user confirms; nothing changes if any id or value is wrong.',
    inputSchema: {
      type: 'object',
      properties: {
        changes: {
          type: 'object',
          description: 'Setting id → new value, such as {"answers.tone": "casual", "notify.flow_success": true}',
          additionalProperties: true,
          [ALSO_NAMED]: ['settings', 'values', 'set'],
        },
        id: { type: 'string', description: 'One setting id, with value', [ALSO_NAMED]: ['setting', 'setting_id', 'key', 'name'] },
        value: { description: 'The new value of id', [ALSO_NAMED]: ['enabled', 'new_value'] },
      },
    },
    annotations: { title: 'Change settings', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
];

function allowedOf(spec: SettingSpec): unknown {
  if (spec.kind === 'number') return `${spec.min ?? ''}–${spec.max ?? ''}`;
  if (spec.kind === 'text') return `text, up to ${spec.maxLength ?? DEFAULT_TEXT_MAX} characters; "" = the built-in default`;
  const choices = spec.choices?.() ?? [];
  return spec.kind === 'list' ? `any of: ${choices.join(', ')}` : choices;
}

export function getSettings(catalog: readonly SettingSpec[], args: Record<string, unknown>): unknown {
  const section = typeof args.section === 'string' ? args.section.trim().toLowerCase() : '';
  if (section && !(SETTING_SECTIONS as readonly string[]).includes(section)) {
    throw new ToolError('invalid_arguments', `section must be one of: ${SETTING_SECTIONS.join(', ')}.`);
  }
  const words = typeof args.query === 'string' ? args.query.toLowerCase().split(/\s+/).filter(Boolean) : [];
  const rows = catalog.filter((spec) => {
    if (section && spec.section !== section) return false;
    const haystack = `${spec.id} ${spec.about}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
  const sections: Record<string, Array<Record<string, unknown>>> = {};
  for (const spec of rows) {
    (sections[spec.section] ??= []).push({
      id: spec.id, value: spec.read(), about: spec.about, ...(spec.kind === 'boolean' ? {} : { allowed: allowedOf(spec) }),
    });
  }
  return { sections, ...(rows.length === 0 ? { note: 'No setting matched; leave out query to see them all.' } : {}), not_here: SETTINGS_NOT_HERE };
}

export function coerceSetting(spec: SettingSpec, raw: unknown): { value: unknown } | { problem: string } {
  switch (spec.kind) {
    case 'boolean': {
      if (typeof raw === 'boolean') return { value: raw };
      const word = String(raw).trim().toLowerCase();
      if (TRUE_WORDS.has(word)) return { value: true };
      if (FALSE_WORDS.has(word)) return { value: false };
      return { problem: 'must be true or false' };
    }
    case 'number': {
      const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
      if (!Number.isFinite(value)) return { problem: 'must be a number' };
      if ((spec.min !== undefined && value < spec.min) || (spec.max !== undefined && value > spec.max)) {
        return { problem: `must be between ${spec.min} and ${spec.max}` };
      }
      return { value };
    }
    case 'text': {
      if (typeof raw !== 'string') return { problem: 'must be text' };
      const max = spec.maxLength ?? DEFAULT_TEXT_MAX;
      return raw.length > max ? { problem: `is longer than ${max} characters` } : { value: raw };
    }
    case 'choice': {
      const choices = spec.choices?.() ?? [];
      const typed = String(raw ?? '').trim().toLowerCase();
      const match = choices.find((choice) => choice.toLowerCase() === typed)
        ?? onlyOne(choices.filter((choice) => typed !== '' && choice.toLowerCase().startsWith(`${typed}-`)));
      return match !== undefined ? { value: match } : { problem: `must be one of: ${choices.join(', ')}` };
    }
    case 'list': {
      const choices = spec.choices?.() ?? [];
      const items = (Array.isArray(raw) ? raw : String(raw ?? '').split(','))
        .map((item) => String(item).trim())
        .filter(Boolean);
      const picked: string[] = [];
      for (const item of items) {
        const match = choices.find((choice) => choice.toLowerCase() === item.toLowerCase());
        if (match === undefined) return { problem: `"${item.slice(0, 40)}" is not one of: ${choices.join(', ')}` };
        if (!picked.includes(match)) picked.push(match);
      }
      return { value: picked };
    }
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function onlyOne<T>(items: readonly T[]): T | undefined {
  return items.length === 1 ? items[0] : undefined;
}

const CALL_KEYS = new Set(['changes', 'id', 'value', 'confirm', 'intent']);

function changesOf(args: Record<string, unknown>): Array<[string, unknown]> {
  const raw = args.changes;
  const wanted: Array<[string, unknown]> = Array.isArray(raw)
    ? raw.flatMap((entry: { id?: unknown; key?: unknown; value?: unknown } | null) => {
      const id = entry?.id ?? entry?.key;
      return typeof id === 'string' ? [[id, entry?.value] as [string, unknown]] : [];
    })
    : raw && typeof raw === 'object' ? Object.entries(raw as Record<string, unknown>) : [];
  if (typeof args.id === 'string' && args.id.trim()) wanted.push([args.id, args.value]);
  for (const [key, value] of Object.entries(args)) {
    if (!CALL_KEYS.has(key)) wanted.push([key, value]);
  }
  return wanted;
}

function findSpec(catalog: readonly SettingSpec[], id: string): SettingSpec | undefined {
  const wanted = id.trim().replace(/^["'`]+|["'`]+$/g, '').toLowerCase();
  return catalog.find((spec) => spec.id.toLowerCase() === wanted)
    ?? onlyOne(catalog.filter((spec) => spec.id.toLowerCase().endsWith(`.${wanted}`)));
}

export interface SettingsPlan {
  planned: Array<{ spec: SettingSpec; value: unknown }>;
  refusal: string | null;
}

export function planSettings(catalog: readonly SettingSpec[], args: Record<string, unknown>, caller: SettingCaller = {}): SettingsPlan {
  const wanted = changesOf(args);
  if (wanted.length === 0) {
    return { planned: [], refusal: 'changes must give at least one setting id and its new value.' };
  }
  const problems: string[] = [];
  const planned: SettingsPlan['planned'] = [];
  for (const [id, raw] of wanted) {
    const spec = findSpec(catalog, id);
    if (!spec) {
      const near = catalog.filter((entry) => id.toLowerCase().split(/[._\s]+/).some((part) => part.length > 2 && entry.id.includes(part))).map((entry) => entry.id);
      problems.push(`"${id.slice(0, 60)}" is not a setting${near.length > 0 ? `; did you mean ${near.slice(0, 5).join(', ')}?` : ''}`);
      continue;
    }
    const coerced = coerceSetting(spec, raw);
    const problem = 'problem' in coerced ? coerced.problem : spec.check?.(coerced.value as never, caller);
    if (problem) problems.push(`${spec.id} ${problem}`);
    else if ('value' in coerced) planned.push({ spec, value: coerced.value });
  }
  if (problems.length === 0) return { planned, refusal: null };
  return { planned: [], refusal: `Nothing was changed. ${problems.join('. ')}. Read yobi_get_settings for the ids and allowed values.` };
}

export function settingsEffects(catalog: readonly SettingSpec[], args: Record<string, unknown>): DescribedRow[] {
  const { planned } = planSettings(catalog, args);
  const effects = planned.flatMap(({ spec, value }) => (sameValue(spec.read(), value) ? [] : spec.sideEffect?.(value as never) ?? []));
  if (effects.length === 0) return [];
  return [...planned.map(({ spec, value }): DescribedRow => ({ key: 'settings', value: `${spec.id}: ${JSON.stringify(value)}` })), ...effects];
}

export async function setSettings(
  catalog: readonly SettingSpec[],
  args: Record<string, unknown>,
  changed: (ids: string[]) => void,
  caller: SettingCaller = {},
): Promise<unknown> {
  const { planned, refusal } = planSettings(catalog, args, caller);
  if (refusal) throw new ToolError('invalid_arguments', refusal);

  const results: Array<Record<string, unknown>> = [];
  const changedIds: string[] = [];
  for (const { spec, value } of planned) {
    const before = structuredClone(spec.read());
    if (sameValue(before, value)) {
      results.push({ id: spec.id, result: 'already set', value: before });
      continue;
    }
    const refused = await spec.write(value as never);
    const after = spec.read();
    if (typeof refused === 'string') {
      results.push({ id: spec.id, result: `not changed: ${refused}`, value: after });
      continue;
    }
    if (sameValue(before, after)) {
      results.push({ id: spec.id, result: 'already set', value: after });
      continue;
    }
    changedIds.push(spec.id);
    results.push({ id: spec.id, result: 'changed', from: before, to: after });
  }
  if (changedIds.length > 0) changed(changedIds);
  return { results };
}
