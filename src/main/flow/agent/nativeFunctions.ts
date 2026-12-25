import { byokNativeTools } from '../../providers/byokClient';
import type { ByokToolCall, ByokToolResult, ByokToolSpec } from '../../providers/byokClient';
import { allActions } from '../../../shared/actions';
import type { ParamDef } from '../../../shared/actions';
import { SKILL_SPECS } from '../../../shared/flowSkillSpecs';
import type { SkillType } from '../../../shared/types';
import type { DeltaParts } from './agentPrompts';
import { USE_SKILL_TOOL } from './agentSkillTool';
import { agentFieldsOf } from './agentTools';

export interface AgentFunctionFacts {
  mcp: boolean;
  ask: boolean;
  deliver: boolean;
  memory: boolean;
  tools: readonly SkillType[];
  textArguments?: boolean;
  skills?: boolean;
}

const OBJECT_ANY = { type: 'object', additionalProperties: true } as const;

const RUN_LEVEL_PROPERTIES = {
  thought: { type: 'string', description: 'Why this action, in a sentence.' },
  plan: { type: 'array', items: { type: 'string' }, description: 'Your plan items, as the rules ask.' },
  plan_done: { type: 'array', items: { type: 'integer' }, description: '1-based plan items now finished.' },
  steps_needed: { type: 'integer', description: 'Tool calls the whole GOAL will take, as the rules ask.' },
  intent: { ...OBJECT_ANY, description: 'What the GOAL lets you change, as the rules ask.' },
} as const;

const DOING = { type: 'string', description: 'A few words for the step title, as the rules ask.' } as const;

const FINISH_MEMORY = {
  type: 'array', items: { type: 'string' },
  description: 'What the MEMORY rule says to save or change, one line each ("memory_add: …"): only what the user told you about their own life that will still matter in a month. Text they gave you to translate, rewrite, reply to or summarize does not count, even where it says "I". Leave out when there is nothing.',
} as const;

function fieldsOfATool(asText: boolean | undefined, what: string, example: string): Record<string, unknown> {
  return asText
    ? { type: 'string', description: `${what}, written as one JSON object: ${example}. Never "{}" for a tool that needs any.` }
    : { ...OBJECT_ANY, description: `${what}.` };
}

function typedProperty(param: ParamDef | undefined, description: string): Record<string, unknown> {
  switch (param?.type.kind) {
    case 'integer': return { type: 'integer', minimum: param.type.min, maximum: param.type.max, description };
    case 'enum': return { type: 'string', enum: [...param.type.values], description };
    case 'flag': return { type: 'boolean', description };
    default: return { type: 'string', description };
  }
}

function declaredToolFunctions(tools: readonly SkillType[]): ByokToolSpec[] {
  const inScope = new Set<string>(tools);
  return allActions().filter((action) => inScope.has(action.type)).map((action) => {
    const fields = agentFieldsOf(SKILL_SPECS.find((candidate) => candidate.type === action.type)!);
    const params: readonly ParamDef[] = action.params;
    const properties = Object.fromEntries(fields.map((field) => [field.key, typedProperty(params.find((param) => param.key === field.key), field.desc)]));
    return spec(action.type, `Run "${action.type}" from TOOLS, its fields as arguments (same as call_tool).`, { ...properties, doing: DOING },
      fields.filter((field) => field.required).map((field) => field.key));
  });
}

function skillFunction(): ByokToolSpec {
  return spec(USE_SKILL_TOOL, 'Load a skill listed under SKILLS, read one of its files or run its script (same as call_tool).', {
    skill: { type: 'string', description: 'Its name, from SKILLS.' },
    file: { type: 'string', description: 'Once it is loaded: a path from its file list.' },
    page: { type: 'string', description: 'A later page of a long text.' },
    run: { type: 'string', description: 'A .mjs or .js script of the skill to run.' },
    args: { type: 'string', description: 'The script\'s arguments, as on a command line.' },
    stdin: { type: 'string', description: 'The script\'s input.' },
    doing: DOING,
  }, ['skill']);
}

function spec(
  name: string, description: string, properties: Record<string, unknown>, required: readonly string[],
): ByokToolSpec {
  return {
    name,
    description,
    parameters: {
      type: 'object',
      properties: { ...properties, ...RUN_LEVEL_PROPERTIES },
      required: [...required],
      additionalProperties: true,
    },
  };
}

export function agentFunctionSpecs(facts: AgentFunctionFacts): ByokToolSpec[] {
  return [
    spec('call_tool', 'Run one tool listed under TOOLS.', {
      tool: { type: 'string', description: 'A tool name from TOOLS.' },
      config: fieldsOfATool(facts.textArguments, 'The tool\'s fields; every value a plain string', '{"date":"2026-10-01"}'),
      doing: DOING,
    }, facts.textArguments ? ['tool', 'config'] : ['tool']),
    ...declaredToolFunctions(facts.tools),
    ...(facts.skills && facts.textArguments ? [skillFunction()] : []),
    ...(facts.mcp
      ? [spec('call_mcp', 'Run one tool listed under MCP TOOLS.', {
          server: { type: 'string', description: 'A server handle from MCP TOOLS.' },
          tool: { type: 'string', description: 'A tool name of that server.' },
          arguments: fieldsOfATool(facts.textArguments, 'The tool\'s arguments, matching its schema', '{"place":"Taipei"}'),
          confirm: { type: 'string', description: 'For a change: the sentence the user is asked, as the rules say.' },
          doing: DOING,
        }, facts.textArguments ? ['server', 'tool', 'arguments'] : ['server', 'tool'])]
      : []),
    ...(facts.ask
      ? [spec('ask_user', 'Pause and ask the user one question. Only call alone.', {
          question: { type: 'string' },
          choices: { type: 'array', items: { type: 'string' } },
        }, ['question'])]
      : []),
    ...(facts.deliver
      ? [spec('deliver', 'Hand the user a step\'s result unchanged. Only call alone.', {
          from: { type: 'integer', description: 'The step number.' },
          title: { type: 'string' },
        }, ['from'])]
      : []),
    spec('finish', 'Give the final answer. Only call alone.', {
      title: { type: 'string', description: 'A short headline.' },
      content: { type: 'string', description: 'The answer.' },
      ...(facts.memory ? { memory: FINISH_MEMORY } : {}),
      done: { type: 'boolean', description: 'false if part of the GOAL is undone.' },
      missing: { type: 'string', description: 'What is left, when done is false.' },
    }, ['content']),
  ];
}

export type NativeToolsMode = { on: true; dialect: string } | { on: false; reason: string };

export function nativeToolsFor(providerUrl: string): NativeToolsMode {
  try {
    return byokNativeTools(providerUrl);
  } catch (err: unknown) {
    return { on: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

export const HELD_FINISH_AT_LIMIT = 'Not accepted yet: the step limit is reached. Call "finish" now with your best written answer.';

export function heldFinishNotAccepted(call: ByokToolCall): ByokToolResult[] {
  return [{ id: call.id, content: HELD_FINISH_AT_LIMIT, isError: true }];
}

export function resultsForCalls(calls: readonly ByokToolCall[], parts: DeltaParts): ByokToolResult[] | null {
  if (calls.length === 0 || calls.length !== parts.blocks.length) return null;
  return calls.map((call, index) => ({
    id: call.id,
    content: parts.blocks[index],
    ...(parts.errors[index] ? { isError: true } : {}),
  }));
}
