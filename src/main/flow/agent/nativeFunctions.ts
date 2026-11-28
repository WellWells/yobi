import { byokNativeTools } from '../../providers/byokClient';
import type { ByokToolCall, ByokToolResult, ByokToolSpec } from '../../providers/byokClient';
import type { DeltaParts } from './agentPrompts';

/**
 * The functions a BYOK `/agent` run offers for native tool calling: one per action shape of the
 * JSON envelope, not one per Yobi tool (the catalog stays text in the first message, and
 * `call_tool.tool` names come from it). A reply's calls are read back as the envelope they stand
 * for (`nativeEnvelope.ts`), so the validators stay the single source of truth and the schemas
 * here are permissive.
 *
 * The list is built once per run from run-constant facts only and sent unchanged every turn: it is
 * the head of the cached prefix on both wire formats. A shape that may become
 * usable later in the run (`deliver`) is offered from the start and refused by the validator until
 * it is.
 */

export interface AgentFunctionFacts {
  /** MCP tools are in this run's catalog. */
  mcp: boolean;
  /** The run may ask the user at all (not a helper, `goalIsAskable`). */
  ask: boolean;
  /** A tool whose result can be handed over as is (`isDeliverableSkill`) is in scope. */
  deliver: boolean;
}

const OBJECT_ANY = { type: 'object', additionalProperties: true } as const;

/** The reply-level fields every function accepts, in a fixed order. */
const RUN_LEVEL_PROPERTIES = {
  thought: { type: 'string', description: 'Why this action, in a sentence.' },
  plan: { type: 'array', items: { type: 'string' }, description: 'Your plan items, as the rules ask.' },
  plan_done: { type: 'array', items: { type: 'integer' }, description: '1-based plan items now finished.' },
  steps_needed: { type: 'integer', description: 'Tool calls the whole GOAL will take, as the rules ask.' },
  intent: { ...OBJECT_ANY, description: 'What the GOAL lets you change, as the rules ask.' },
} as const;

const DOING = { type: 'string', description: 'A few words for the step title, as the rules ask.' } as const;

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

/** The run's functions, in a fixed order with fixed text: byte-identical on every request of the run. */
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
      done: { type: 'boolean', description: 'false if part of the GOAL is undone.' },
      missing: { type: 'string', description: 'What is left, when done is false.' },
    }, ['content']),
  ];
}

/** This run's native tool calling: on with its wire format, or off and why (logged once per run). */
export type NativeToolsMode = { on: true; dialect: string } | { on: false; reason: string };

/**
 * Whether the run behind `providerUrl` offers native tools. Anything that keeps the switch from
 * being read leaves it off, and the run uses the JSON-text envelope.
 */
export function nativeToolsFor(providerUrl: string): NativeToolsMode {
  try {
    return byokNativeTools(providerUrl);
  } catch (err: unknown) {
    return { on: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/** What a held `finish` is answered with on the turn the step limit leaves no room for the hold. */
export const HELD_FINISH_AT_LIMIT = 'Not accepted yet: the step limit is reached. Call "finish" now with your best written answer.';

/**
 * The result for a `finish` that was held while the next turn must finish (`mustFinish` says no
 * hold): the hold's notice is not sent, and the steps of the delta are the ones that finish had
 * already read, so neither is its result.
 */
export function heldFinishNotAccepted(call: ByokToolCall): ByokToolResult[] {
  return [{ id: call.id, content: HELD_FINISH_AT_LIMIT, isError: true }];
}

/**
 * The results that answer the last reply's calls, one per id in the model's order, each the block
 * of the step that call became. `null` when they do not line up one to one: the conversation is
 * then rebuilt rather than sent with a call left unanswered (a 400 on both wire formats).
 */
export function resultsForCalls(calls: readonly ByokToolCall[], parts: DeltaParts): ByokToolResult[] | null {
  if (calls.length === 0 || calls.length !== parts.blocks.length) return null;
  return calls.map((call, index) => ({
    id: call.id,
    content: parts.blocks[index],
    ...(parts.errors[index] ? { isError: true } : {}),
  }));
}
