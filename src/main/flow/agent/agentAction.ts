import { didYouMean } from '../../../shared/nearestName';
import { checkModelConfig, echoName } from '../../../shared/actions';
import type { SkillType } from '../../../shared/types';
import { SKILL_SPECS } from '../../../shared/flowSkillSchema';
import { unwrapMarkdownLink, unwrapSelfLinks, unwrapSelfLinksDeep } from '../../../shared/markdownLinkUnwrap';
import { builtinConfigKeys, builtinRequiredFields, isBuiltinTool } from './agentBuiltins';
import { sendLog } from '../../helpers';
import type { AgentBuiltinTool } from './agentBuiltins';
import { legalToolMeant } from './agentLegal';
import { readDoing } from './agentDoing';
import { readPlanFields, readStepBudget } from './agentPrompts';
import { fieldsBeside, fieldsFrom, givenTwice, givenTwiceError, mergedFields, notWholeError } from './looseCalls';
import { readIntent } from './actionGate';
import type { GoalIntent } from './actionGate';
import type { Validation } from './structuredLlm';
import { isImplicitFinish } from './proseFinish';
import { isAllowedTool, FULL_TOOL_SCOPE, WEB_SKILL_SET, isHelpTool, toolNames } from './agentToolScope';
import type { AgentToolScope, AgentHelpTool } from './agentToolScope';
import { visibleFieldsOf } from './agentToolDocs';

export function stepNumberIn(text: string): number {
  const numbers = text.match(/\d+/g) ?? [];
  return numbers.length === 1 ? Number(numbers[0]) : Number.NaN;
}

function allowedConfigKeys(type: string): Set<string> {
  if (isHelpTool(type)) return new Set(['tool']);
  if (isBuiltinTool(type)) return new Set(builtinConfigKeys(type));
  const spec = SKILL_SPECS.find((entry) => entry.type === type);
  return new Set(spec ? visibleFieldsOf(spec).map((field) => field.key) : []);
}

function requiredFieldsFor(type: SkillType | AgentBuiltinTool | AgentHelpTool): string[] {
  if (isHelpTool(type)) return ['tool'];
  if (isBuiltinTool(type)) return builtinRequiredFields(type);
  const spec = SKILL_SPECS.find((s) => s.type === type);
  return spec ? spec.fields.filter((f) => f.required).map((f) => f.key) : [];
}

export interface AgentAction {
  thought: string;
  action: 'call_tool' | 'finish' | 'ask_user' | 'deliver';
  tool?: SkillType | AgentBuiltinTool | AgentHelpTool;
  config?: Record<string, string>;
  title?: string;
  content?: string;
  question?: string;
  from?: number;
  plan?: string[];
  planDone?: number[];
  stepsNeeded?: number;
  intent?: GoalIntent;
  doing?: string;
  choices?: string[];
  done?: boolean;
  missing?: string;
  implicit?: boolean;
  memory?: string;
}

const MEMORY_FIELD_MAX = 1_200;
const MEMORY_FIELD_LINE = /^memory\\?_(?:add|update|forget)\s*[:：]/i;

export function readMemoryLines(obj: Record<string, unknown>): { memory?: string } {
  const raw = Array.isArray(obj.memory)
    ? obj.memory.filter((line): line is string => typeof line === 'string').join('\n')
    : typeof obj.memory === 'string' ? obj.memory : '';
  const lines = raw.slice(0, MEMORY_FIELD_MAX).split(/\r?\n/).map((line) => line.trim()).filter((line) => MEMORY_FIELD_LINE.test(line));
  return lines.length > 0 ? { memory: lines.join('\n') } : {};
}

export function withMemoryLines(content: string, obj: Record<string, unknown>): string {
  const held = new Set(content.split(/\r?\n/).map((line) => line.trim()));
  const fresh = (readMemoryLines(obj).memory ?? '').split('\n').filter((line) => line && !held.has(line));
  return fresh.length > 0 ? `${content}\n\n${fresh.join('\n')}` : content;
}

const MAX_CHOICES = 4;
const MAX_CHOICE_CHARS = 120;

export function readChoices(obj: Record<string, unknown>): { choices?: string[] } {
  if (!Array.isArray(obj.choices)) return {};
  const choices = [...new Set(obj.choices
    .filter((choice): choice is string => typeof choice === 'string')
    .map((choice) => choice.replace(/\s+/g, ' ').trim().slice(0, MAX_CHOICE_CHARS))
    .filter(Boolean))].slice(0, MAX_CHOICES);
  return choices.length > 0 ? { choices } : {};
}

export interface FinalAnswer {
  title: string;
  content: string;
  done?: boolean;
  missing?: string;
}

const MAX_MISSING_CHARS = 160;

export function readCompletion(obj: Record<string, unknown>): { done?: boolean; missing?: string } {
  const raw = obj.done;
  const done = typeof raw === 'boolean' ? raw
    : typeof raw === 'string' && /^(true|false)$/i.test(raw.trim()) ? raw.trim().toLowerCase() === 'true'
      : undefined;
  if (done === undefined) return {};
  if (done) return { done };
  const missing = typeof obj.missing === 'string'
    ? obj.missing.replace(/\s+/g, ' ').trim().slice(0, MAX_MISSING_CHARS)
    : '';
  return { done, ...(missing ? { missing } : {}) };
}

export function looksLikeRawData(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return false;
  try {
    const parsed = JSON.parse(trimmed);
    return typeof parsed === 'object' && parsed !== null;
  } catch {
    return false;
  }
}

export function validateFinalAnswer(json: unknown): Validation<FinalAnswer> {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, error: 'The response must be a single JSON object {"title": string, "content": string}.' };
  }
  const obj = json as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const content = typeof obj.content === 'string' ? obj.content.trim() : '';
  if (!title && !isImplicitFinish(obj)) return { ok: false, error: 'The answer needs a non-empty "title" string.' };
  if (!content) return { ok: false, error: 'The answer needs a non-empty "content" string.' };
  if (looksLikeRawData(content)) {
    return {
      ok: false,
      error: '"content" must be a written answer in prose synthesized from the observations — not raw JSON, a data array, or a list of links.',
    };
  }
  return { ok: true, value: { title, content, ...readCompletion(obj) } };
}

const URL_VALUED_KEYS = new Set(['url', 'link']);

const URL_LIST_KEYS = new Set(['urls']);

function coerceConfigValue(value: unknown, key: string): string {
  if (URL_LIST_KEYS.has(key)) {
    if (typeof value === 'string') return unwrapSelfLinks(value);
    if (Array.isArray(value)) return JSON.stringify(unwrapSelfLinksDeep(value));
  }
  if (typeof value === 'string') return URL_VALUED_KEYS.has(key) ? unwrapMarkdownLink(value) : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  return JSON.stringify(value);
}

const MIN_QUESTION_CHARS = 4;

export type AskGate = boolean | 'no_request';

const ASK_REFUSED_NO_BUDGET = 'You cannot ask the user anything now — there is no budget left to act on a reply. Output a "finish" action with your best answer from the observations.';
const ASK_REFUSED_NO_REQUEST = 'You cannot ask the user anything about this GOAL — it holds no request of its own (a greeting, a lone number or word). If it answers something in the conversation above, do what that answer asks; otherwise output a brief "finish" action with "done": true.';

export function validateAgentAction(
  json: unknown,
  allowAsk: AskGate = false,
  scope: AgentToolScope = FULL_TOOL_SCOPE,
  deliverable: readonly number[] = [],
  batch = false,
): Validation<AgentAction> {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, error: 'The response must be a single JSON object.' };
  }
  const obj = json as Record<string, unknown>;
  const thought = typeof obj.thought === 'string' ? obj.thought : '';
  const action = obj.action;

  if (action === 'ask_user' && allowAsk !== true) {
    return { ok: false, error: allowAsk === 'no_request' ? ASK_REFUSED_NO_REQUEST : ASK_REFUSED_NO_BUDGET };
  }

  if (action === 'deliver') {
    if (deliverable.length === 0) {
      return {
        ok: false,
        error: 'There is no step whose observation is a finished answer, so "deliver" is not available. Output a "finish" action and write the answer yourself.',
      };
    }
    const from = typeof obj.from === 'number' ? obj.from : stepNumberIn(String(obj.from ?? ''));
    if (!deliverable.includes(from)) {
      return {
        ok: false,
        error: `"from" must be one of these step numbers: ${deliverable.join(', ')}. Got "${String(obj.from ?? '')}".`,
      };
    }
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (!title) return { ok: false, error: 'A "deliver" action needs a non-empty "title" string.' };
    return { ok: true, value: { thought, action: 'deliver', title, from, ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj) } };
  }

  if (action !== 'call_tool' && action !== 'finish' && action !== 'ask_user') {
    const shapes = [
      '"call_tool"',
      ...(batch ? ['"call_tools"'] : []),
      ...(allowAsk === true ? ['"ask_user"'] : []),
      ...(deliverable.length > 0 ? ['"deliver"'] : []),
      '"finish"',
    ];
    const listed = `${shapes.slice(0, -1).join(', ')} or ${shapes[shapes.length - 1]}`;
    return { ok: false, error: `The "action" field must be exactly ${listed}.` };
  }

  if (action === 'ask_user') {
    const question = typeof obj.question === 'string' ? obj.question.trim() : '';
    if (question.length < MIN_QUESTION_CHARS) {
      return { ok: false, error: 'An "ask_user" action needs a "question" string containing one specific question for the user.' };
    }
    return {
      ok: true,
      value: { thought, action: 'ask_user', question, ...readChoices(obj), ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj) },
    };
  }

  if (action === 'finish') {
    const answer = validateFinalAnswer(obj);
    if (!answer.ok) return { ok: false, error: answer.error };
    return {
      ok: true,
      value: {
        thought, action: 'finish', title: answer.value.title, content: withMemoryLines(answer.value.content, obj),
        ...readCompletion(obj), ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj),
        ...(isImplicitFinish(obj) ? { implicit: true } : {}),
      },
    };
  }

  const tool = legalToolMeant(typeof obj.tool === 'string' ? obj.tool : '');
  const names = toolNames(scope);
  const rejectTool: Validation<AgentAction> = {
    ok: false,
    error: `"tool" must be one of: ${names.join(', ')}. Got "${tool}".${didYouMean(tool, names)}`,
  };
  if (!isAllowedTool(tool) && !isBuiltinTool(tool) && !isHelpTool(tool)) return rejectTool;
  if (WEB_SKILL_SET.has(tool as SkillType) && !names.includes(tool)) {
    return {
      ok: false,
      error: `Web search is off in this chat, so "${tool}" cannot run. Answer from what you know in "finish", say it was not checked online, and that turning Web on lets you check it.`,
    };
  }
  if (!names.includes(tool)) return rejectTool;

  const written = fieldsFrom(obj.config) ?? obj.config;
  if (typeof written === 'string') return { ok: false, error: notWholeError('config') };
  if (written !== undefined && (typeof written !== 'object' || written === null || Array.isArray(written))) {
    return { ok: false, error: 'The "config" field must be a JSON object of string values.' };
  }
  const allowed = allowedConfigKeys(tool);
  const beside = Object.fromEntries(Object.entries(fieldsBeside(obj)).filter(([key]) => allowed.has(key)));
  const twice = givenTwice((written ?? {}) as Record<string, unknown>, beside);
  if (twice !== null) return { ok: false, error: givenTwiceError(twice) };
  const rawConfig = Object.keys(beside).length > 0 ? mergedFields(beside, (written ?? {}) as Record<string, unknown>) : written;
  if (tool === 'ai_usage' && Object.keys(rawConfig ?? {}).length > 0) {
    return { ok: false, error: 'Tool "ai_usage" accepts no config fields.' };
  }
  let config: Record<string, string> = {};
  const dropped: string[] = [];
  const droppedValues: Record<string, string> = {};
  for (const [key, value] of Object.entries((rawConfig as Record<string, unknown>) ?? {})) {
    if (!allowed.has(key)) {
      dropped.push(key);
      droppedValues[key] = coerceConfigValue(value, key);
      continue;
    }
    config[key] = coerceConfigValue(value, key);
  }
  const checked = checkModelConfig(tool, config, droppedValues, [...allowed]);
  if (checked.error) return { ok: false, error: checked.error };
  config = checked.config;

  const missing = requiredFieldsFor(tool).filter((key) => !(config[key] ?? '').trim());
  if (missing.length > 0) {
    const ignored = dropped.length > 0
      ? ` Not fields of "${tool}" (ignored): ${dropped.map(echoName).join(', ')}. Its fields: ${[...allowed].join(', ')}.`
      : '';
    return {
      ok: false,
      error: `Tool "${tool}" is missing required config field(s): ${missing.join(', ')}.${ignored}`,
    };
  }
  if (dropped.length > 0) sendLog(`🧹 [Agent] ${tool}: ignored config key(s) it does not have: ${dropped.join(', ')}`);

  return {
    ok: true,
    value: { thought, action: 'call_tool', tool, config, ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj), ...readDoing(obj, tool), ...readMemoryLines(obj) },
  };
}
