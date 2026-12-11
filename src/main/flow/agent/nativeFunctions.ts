import { byokNativeTools } from '../../providers/byokClient';
import type { ByokToolCall, ByokToolResult, ByokToolSpec } from '../../providers/byokClient';
import type { DeltaParts } from './agentPrompts';

export interface AgentFunctionFacts {
  mcp: boolean;
  ask: boolean;
  deliver: boolean;
  memory: boolean;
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
      config: { ...OBJECT_ANY, description: 'The tool\'s fields; every value a plain string.' },
      doing: DOING,
    }, ['tool']),
    ...(facts.mcp
      ? [spec('call_mcp', 'Run one tool listed under MCP TOOLS.', {
          server: { type: 'string', description: 'A server handle from MCP TOOLS.' },
          tool: { type: 'string', description: 'A tool name of that server.' },
          arguments: { ...OBJECT_ANY, description: 'The tool\'s arguments, matching its schema.' },
          confirm: { type: 'string', description: 'For a change: the sentence the user is asked, as the rules say.' },
          doing: DOING,
        }, ['server', 'tool'])]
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
