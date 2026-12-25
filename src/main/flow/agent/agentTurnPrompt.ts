import { type AgentChatLine, type AgentLinkedPage, type AgentReplyContext } from '../../../shared/types';
import { emptyPlan, planComplete, renderPlan, planRequest, PLAN_PROGRESS, PLAN_DONE_NUDGE } from './agentPlan';
import type { AgentPlan } from './agentPlan';
import { SCRATCH_IN_PROMPT, UNMEASURED_FIT, renderScratch } from './agentScratch';
import type { ScratchEntry, PromptFit } from './agentScratch';
import { evidenceSections, inGroup, readOnlyConnectorsSection, chatSections, historySection } from './agentChatSections';
import {
  renderEnvironment, SITE_FILES_UNSEEN, approachFull, SUBAGENT_ROLE, approachLean, APPROACH_HEADER,
  IDENTITY_RULES, OWN_DATA_FIRST, PAST_CONVERSATIONS, DELIVER_RULES, PRECEDENCE, ASK_RULES, ASK_BEFORE_CHANGE, CHANGE_RULES,
  INTENT_REQUEST, NO_WRITE_LANDED, DONE_RULE, MATH_RULE, heldNotice, OFFLOAD_HINT, STALL_WARNING,
  deliverNotice, NO_QUESTIONS_LEFT, finishHooks,
} from './agentPromptRules';
import type { HeldFinish } from './agentPromptRules';

function batchShape(mcpGrammar: boolean): string {
  const items = [
    '{"doing","tool","config"}',
    ...(mcpGrammar ? ['{"doing","server","name","arguments"}'] : []),
  ].join(' or ');
  return `  {"thought": string, "action": "call_tools", "calls": [2-3 of ${items}]}`;
}

const BATCH_RULES: readonly string[] = [
  '- "call_tools": 2-3 READ calls at once when none needs another\'s result (one lookup per subject',
  '  compared, one read per account). Never a change or a question.',
];

const BATCH_RULES_LEAN: readonly string[] = [
  '- "call_tools": 2-3 calls at once when none needs another\'s result (one lookup per subject',
  '  compared, one read per account). Independent changes may go together too: they run one by one',
  '  in your order, and one that needs the user\'s OK goes last. Never a question.',
];

function nativeBatchRules(changes: boolean): string[] {
  return [
    '- Several calls in one reply are a batch (what "call_tools" means anywhere below): 2-3 calls when',
    '  none needs another\'s result (one lookup per subject compared, one read per account).',
    ...(changes
      ? ['  Independent changes may go together too: they run one by one in your order, and one that needs',
         '  the user\'s OK goes last.']
      : ['  Reads only.']),
  ];
}

function nativeShapeRules(opts: {
  mcpGrammar: boolean; allowAsk: boolean; doingLanguage?: string; hooks: string; compare: boolean;
}): string[] {
  return [
    `- Act ONLY by calling the provided functions: "call_tool" runs a tool from TOOLS${opts.mcpGrammar ? ', "call_mcp" one from MCP TOOLS' : ''}.`,
    `  Give every call ${doingField(opts.doingLanguage)}.`,
    ...(opts.allowAsk ? ['- "ask_user" asks the user one question, with optional "choices".'] : []),
    '- Answer with "finish" ("title", "content", "done"), so the answer says whether the GOAL is done.',
    '  A reply that calls no function is taken as your final answer. "finish", "ask_user" and "deliver"',
    '  are always the only call in a reply.',
    ...(opts.hooks ? [`  ${opts.hooks}`] : []),
    ...(opts.compare ? ['- Comparing two subjects is two independent lookups: two calls in one reply.'] : []),
  ];
}

function batchExample(webTools: boolean): string[] {
  return [
    '- Comparing two subjects is two independent lookups, sent together:',
    '<example>',
    webTools
      ? '{"thought":"Two brands, two separate lookups","action":"call_tools","calls":[{"doing":"Checking Anker prices","tool":"research","config":{"query":"Anker 100W charger models and prices"}},{"doing":"Checking UGREEN prices","tool":"research","config":{"query":"UGREEN 100W charger models and prices"}}]}'
      : '{"thought":"Two cities, two separate lookups","action":"call_tools","calls":[{"doing":"Checking Tokyo weather","tool":"weather","config":{"location":"Tokyo"}},{"doing":"Checking Taipei weather","tool":"weather","config":{"location":"Taipei"}}]}',
    '</example>',
  ];
}

const KNOWLEDGE_CALL_EXAMPLE = '{"thought":"I need what the documents say about it","doing":"Searching the documents","action":"call_tool","tool":"kb_search","config":{"query":"amount due date invoice"}}';

function callExample(webTools: boolean, knowledgeOnly = false): string {
  if (knowledgeOnly) return KNOWLEDGE_CALL_EXAMPLE;
  return webTools
    ? '{"thought":"I need current prices before I can compare them","doing":"Checking RTX 5080 prices","action":"call_tool","tool":"research","config":{"query":"RTX 5080 current retail price"}}'
    : '{"thought":"I need the current conditions before I can advise","doing":"Checking Taipei weather","action":"call_tool","tool":"weather","config":{"location":"Taipei"}}';
}

function doingField(language?: string): string {
  return `"doing": <few words, ${language ?? 'ANSWER LANGUAGE'}, no tool names>`;
}

export interface TurnPromptOptions {
  goal: string;
  catalog: string;
  scratch: ScratchEntry[];
  mustFinish: boolean;
  lean: boolean;
  mcpGrammar?: boolean;
  scratchSlots?: number;
  scratchFit?: PromptFit;
  history?: string;
  stalled?: boolean;
  offload?: boolean;
  allowAsk?: boolean;
  askSpent?: boolean;
  builtinCatalogLength?: number;
  changeRules?: boolean;
  runtimeContext?: string;
  earlierActions?: string;
  userDataSources?: boolean;
  pastConversations?: boolean;
  writesAllFailed?: boolean;
  plan?: AgentPlan;
  deliverable?: readonly number[];
  userMemory?: string;
  currentRecap?: string;
  skillPage?: string;
  batchGrammar?: boolean;
  delegate?: boolean;
  delegateBatch?: number;
  reestimate?: string;
  stepCap?: number;
  subagent?: boolean;
  flowTools?: boolean;
  webTools?: boolean;
  held?: HeldFinish;
  replyTo?: AgentReplyContext;
  recentChat?: readonly AgentChatLine[];
  chatRecap?: boolean;
  linkedPage?: AgentLinkedPage;
  attachedFiles?: readonly string[];
  withheldConnectors?: readonly string[];
  readOnlyConnectors?: readonly string[];
  siteRules?: readonly string[];
  answerLanguage?: string;
  doingLanguage?: string;
  knowledgeOnly?: readonly string[];
  nativeTools?: boolean;
}

function shapeCount(mcpGrammar: boolean, allowAsk: boolean, canDeliver: boolean, batch: boolean): string {
  const count = 2 + (mcpGrammar ? 1 : 0) + (allowAsk ? 1 : 0) + (canDeliver ? 1 : 0) + (batch ? 1 : 0);
  return `these ${count} shapes`;
}

export function buildTurnPrompt(opts: TurnPromptOptions): string {
  const { head, tail } = turnPromptParts(opts);
  return `${head}\n${tail}`;
}

export function turnPromptHeads(prompt: string, opts: TurnPromptOptions): number[] {
  const head = `${turnPromptParts(opts).head}\n`;
  if (prompt.length <= head.length || !prompt.startsWith(head)) return [];
  const connectors = opts.catalog.length - (opts.builtinCatalogLength ?? opts.catalog.length);
  return connectors > 0 ? [head.length - 1 - connectors, head.length] : [head.length];
}

function turnPromptParts(opts: TurnPromptOptions): { head: string; tail: string } {
  const {
    goal, catalog, scratch, mustFinish, lean,
    mcpGrammar = false,
    scratchSlots = SCRATCH_IN_PROMPT, scratchFit = UNMEASURED_FIT, history = '',
    stalled = false, offload = false, changeRules = false, writesAllFailed = false,
    userDataSources = false, pastConversations = false, plan = emptyPlan(), runtimeContext = '', earlierActions = '',
    userMemory = '', batchGrammar: batch = false, flowTools = true, webTools = true, held, answerLanguage, doingLanguage,
    delegate = false, delegateBatch, reestimate = '', stepCap, subagent = false, siteRules = [], knowledgeOnly,
  } = opts;
  const planned = plan.steps.length > 0;
  const finished = planComplete(plan) && !held;
  const native = lean && opts.nativeTools === true;
  const askSpent = lean && opts.askSpent === true;
  const allowAsk = opts.allowAsk === true || askSpent;
  const deliverable = lean ? [] : opts.deliverable ?? [];
  const canDeliver = deliverable.length > 0;
  const planRules = mustFinish
    ? []
    : planned ? PLAN_PROGRESS : [...planRequest(lean, stepCap), ...(changeRules ? INTENT_REQUEST : [])];
  const stateRules = lean
    ? [
        ...(planRules.length > 0 ? ['', 'WITH THIS ACTION:', ...planRules] : []),
        ...(opts.deliverable?.length ? ['', ...deliverNotice(opts.deliverable, native)] : []),
        ...(askSpent ? ['', NO_QUESTIONS_LEFT] : []),
      ]
    : [];
  const shapes = native
    ? nativeShapeRules({
      mcpGrammar, allowAsk, doingLanguage, hooks: finishHooks(userMemory), compare: batch && !knowledgeOnly,
    })
    : [
        `- Output ONLY one JSON object — no prose, no markdown code fences${lean ? '' : SITE_FILES_UNSEEN}.`,
        `- Use exactly one of ${shapeCount(mcpGrammar, allowAsk, canDeliver, batch)}:`,
        `  {"thought": string, ${doingField(doingLanguage)}, "action": "call_tool", "tool": <a tool name>, "config": {...}}`,
        ...(mcpGrammar
          ? ['  {"thought": string, "doing": string, "action": "call_mcp", "server": <a handle from MCP TOOLS>, "name": <a tool name>, "arguments": {...}}']
          : []),
        ...(batch ? [batchShape(mcpGrammar)] : []),
        ...(allowAsk
          ? ['  {"thought": string, "action": "ask_user", "question": string, "choices": [optional strings]}']
          : []),
        ...(canDeliver
          ? [`  {"thought": string, "action": "deliver", "title": string, "from": <one of step ${deliverable.join(' or ')}>}`]
          : []),
        '  {"thought": string, "action": "finish", "title": string, "content": string, "done": boolean}',
        ...(finishHooks(userMemory) ? [`  ${finishHooks(userMemory)}`] : []),
        '- A real "call_tool" action:',
        '<example>',
        callExample(webTools, knowledgeOnly !== undefined),
        '</example>',
        ...(lean && batch && !knowledgeOnly ? batchExample(webTools) : []),
      ];
  const batchRules = native ? nativeBatchRules(!subagent) : lean && !subagent ? BATCH_RULES_LEAN : BATCH_RULES;
  const nextAction = mustFinish
    ? native
      ? 'You have reached the step limit. You MUST now call "finish" whose "content" is your best written answer, synthesized from the observations above.'
      : 'You have reached the step limit. You MUST now output a "finish" action whose "content" is your best written answer, synthesized from the observations above.'
    : finished
      ? PLAN_DONE_NUDGE
      : native ? 'Decide the next action and call it now.' : 'Decide the next single action and output its JSON now.';
  const head = [
    'You are Yobi\'s autonomous agent. You DO tasks yourself with the TOOLS below, not generic how-to',
    'advice. Read the GOAL, then ACT: call tools, observe, repeat, and finish with a real answer.',
    '',
    ...(subagent ? [...SUBAGENT_ROLE, ''] : []),
    ...renderEnvironment(answerLanguage),
    '',
    ...(userMemory.trim() ? [userMemory.trim(), ''] : []),
    APPROACH_HEADER,
    ...IDENTITY_RULES,
    ...(userDataSources ? OWN_DATA_FIRST : []),
    ...(pastConversations ? PAST_CONVERSATIONS : []),
    ...(knowledgeOnly ?? (lean ? approachLean(webTools, { batch, delegate, ask: allowAsk, native }) : approachFull(flowTools, webTools))),
    ...(changeRules ? ['', ...CHANGE_RULES] : []),
    '',
    'OUTPUT RULES (critical):',
    ...shapes,
    ...(canDeliver ? DELIVER_RULES : []),
    '- To finish, "title" is a short headline and "content" is the answer, in the ANSWER LANGUAGE, drawn from',
    '  the observations — its LENGTH matched to the question (a simple factual one gets 1-2',
    `  sentences), each web fact keeping its [n] source number (no titles or URLs${lean ? ', no source list: the app adds it' : ''}). Prose by default,`,
    '  Markdown (list, table) when the answer has that shape; never raw data, bare links, or JSON.',
    ...(lean ? [MATH_RULE] : []),
    DONE_RULE,
    '- "config" values MUST be plain strings. Provide every field marked REQUIRED.',
    ...(mcpGrammar
      ? [
          '- For an MCP TOOLS entry use "call_mcp": "arguments" is a JSON object matching that tool;',
          '  never flatten nested objects/arrays to strings.',
          '- Labels: (read) runs at once; (draft) makes something the user reviews; (write) edits, moves or creates;',
          '  (send) reaches other people; (delete) removes. Anything not (read) is checked before it runs.',
        ]
      : []),
    ...(batch ? batchRules : []),
    ...(batch && lean && delegate && delegateBatch ? [`  Up to ${delegateBatch} when every call is "delegate".`] : []),
    ...(allowAsk ? ASK_RULES : []),
    ...(allowAsk && changeRules ? ASK_BEFORE_CHANGE : []),
    '- Use concrete literal values — NEVER {{placeholder}} notation.',
    '- Only call a tool listed under TOOLS or MCP TOOLS, using only its documented keys.',
    '- Never repeat an identical tool call.',
    ...(lean ? [] : planRules),
    '',
    ...PRECEDENCE,
    '',
    'TOOLS:',
    catalog,
  ];
  const tail = [
    ...stateRules,
    ...historySection(history, inGroup(opts)),
    ...evidenceSections(runtimeContext, earlierActions),
    ...chatSections(opts),
    ...readOnlyConnectorsSection(opts.readOnlyConnectors),
    ...(opts.currentRecap ? ['', opts.currentRecap] : []),
    ...(opts.skillPage ? ['', SKILL_PAGE_HEADING, opts.skillPage] : []),
    '',
    'GOAL:',
    goal.trim(),
    '',
    ...(planned ? [...renderPlan(plan), ''] : []),
    renderScratch(scratch, scratchSlots, scratchFit.budget, scratchFit.measure),
    '',
    ...(stalled && !mustFinish && !finished ? [...STALL_WARNING, ''] : []),
    ...(offload && !mustFinish && !finished ? [...OFFLOAD_HINT, ''] : []),
    ...(writesAllFailed ? [...NO_WRITE_LANDED, ''] : []),
    ...(held && !mustFinish ? [...heldNotice(held), ''] : []),
    ...(reestimate && !mustFinish ? [reestimate, ''] : []),
    ...(siteRules.length > 0 && !mustFinish ? [...siteRules, ''] : []),
    nextAction,
  ];
  return { head: head.join('\n'), tail: tail.join('\n') };
}

export const SKILL_PAGE_HEADING = 'SKILL LOADED EARLIER (its instructions again, read from its file; keep following them):';
