import type { SkillSpec, SkillType } from './flowSkillSpecs';
import { SKILL_OUTPUT, SKILL_SPECS, SKILLS_WITHOUT_OUTPUT_KEY } from './flowSkillSpecs';
import { SKILL_NOTES } from './flowSkillNotes';
import { formatLocalMoment } from './flowRunAt';
import type { FlowClarification } from './types';

export const ALWAYS_INCLUDED_SKILLS: readonly SkillType[] = [
  'loop', 'end_loop', 'if', 'end_if', 'stop', 'break', 'continue', 'comment',
];

export const MAX_SELECTED_SKILLS = 8;

/**
 * The most of a rejected reply a generation or revision repair prompt quotes back. Less is quoted
 * when the provider cannot hold this much on top of the full prompt (`fitRepairExcerpt`).
 */
export const REPAIR_EXCERPT_MAX_CHARS = 2_000;

/** The assessment's own ceiling: its reply is a short object, and a long one is mostly chatter. */
const ASSESS_REPAIR_EXCERPT_MAX_CHARS = 1_000;

/** The head of a rejected reply, never ending on half a surrogate pair. */
export function repairExcerpt(previousResponse: string, maxChars: number): string {
  const cut = previousResponse.trim().slice(0, Math.max(0, maxChars));
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

function renderSkillBrief(spec: SkillSpec): string {
  return `- "${spec.type}": ${spec.brief}`;
}

export function buildSkillIndex(): string {
  return SKILL_SPECS.map(renderSkillBrief).join('\n');
}

export function renderSkillLine(spec: SkillSpec): string {
  const hasOutput = !SKILLS_WITHOUT_OUTPUT_KEY.includes(spec.type);
  const fields = spec.fields.length === 0
    ? 'config: {} (empty object)'
    : `config keys: ${spec.fields.map((f) => `"${f.key}" (${f.desc}${f.required ? '; REQUIRED' : ''})`).join('; ')}`;
  const outputDoc = SKILL_OUTPUT[spec.type];
  const output = outputDoc ? ` OUTPUT: ${outputDoc}` : '';
  return `- "${spec.type}"${hasOutput ? '' : ' [no outputKey]'}: ${spec.summary} ${fields}${output}`;
}

const KNOWN_SKILLS = new Set<string>(SKILL_SPECS.map((spec) => spec.type));
const CONTROL_SET = new Set<string>(ALWAYS_INCLUDED_SKILLS);

export function resolveSelectedSkills(requested: readonly string[]): SkillType[] {
  const working: string[] = [];
  for (const name of requested) {
    if (!KNOWN_SKILLS.has(name) || CONTROL_SET.has(name) || working.includes(name)) continue;
    working.push(name);
    if (working.length >= MAX_SELECTED_SKILLS) break;
  }
  const wanted = new Set<string>([...working, ...ALWAYS_INCLUDED_SKILLS]);
  return SKILL_SPECS.filter((spec) => wanted.has(spec.type)).map((spec) => spec.type);
}

function renderNotes(skills: readonly SkillType[]): string[] {
  const notes = skills
    .map((type) => ({ type, note: SKILL_NOTES[type] }))
    .filter((entry): entry is { type: SkillType; note: string } => Boolean(entry.note))
    .map((entry) => `- "${entry.type}": ${entry.note}`);
  if (notes.length === 0) return [];
  return [
    '',
    'NOTES ON THE SKILLS ABOVE (mistakes that produce a flow which validates but does not work):',
    ...notes,
  ];
}

const TRIGGER_BRIEFS: readonly string[] = [
  '- "cron": run on a SCHEDULE — any repeating time, from every few seconds to specific days and times (e.g. every minute, every weekday at 08:00) — or ONCE at a given moment ("in 5 minutes", "tomorrow at 8"; the flow then deletes itself). Runs in the background while the app is open; no external scheduler needed.',
  '- "hotkey": run when the user presses a global keyboard shortcut, from anywhere on the desktop.',
  '- "bot": run when the user sends a /command to the chat bot (Telegram, LINE, Discord, Slack); their message text becomes an input variable.',
  '- "chat": run when the user types a /command in the app\'s own chat box; the text after it becomes an input variable.',
  '- "system": run when the computer does something: "systemEvent" is "signin" (the user gets into the computer: signs in or unlocks the screen; use it for "when I log in"), "startup" (only when the app itself starts), "resume" (wakes from sleep), "unlock" or "lock" (the screen).',
  '- "file": run once for each NEW file that lands in a folder on this computer (a downloaded invoice, a saved scan), as soon as it has finished writing; the run gets that file\'s path. No polling needed.',
  '- "message": run when someone writes in a chosen LINE chat on this PC, or a Telegram group the bot is in; the run gets the message and its pictures (forward, translate or filter chat messages to another app).',
  '- "manual": run only when the user presses Run. The default when the request implies no timing.',
];

const ASSESS_EXAMPLE = JSON.stringify(
  {
    skills: ['rss', 'browser', 'llm', 'bot'],
    trigger: 'cron',
    outline: [
      'Every weekday at 08:00, fetch new articles from the feed',
      'Read each article and summarize it',
      'Send each summary to Telegram',
    ],
    gaps: [],
    questions: ['Which feed should it read?'],
    verdict: 'full',
  },
  null,
  2,
);

export const MAX_ASSESS_QUESTIONS = 3;

/**
 * The request with the answers the user gave folded in, so assessment and generation read the
 * same text. One helper rather than a parameter on each builder: the "MUST be []" rule in the
 * assess prompt keys off this exact wording, and a second place to write it is a second place
 * for it to drift out of step.
 */
export function withClarifications(
  goal: string,
  answered: readonly FlowClarification[],
): string {
  const lines = answered
    .filter((entry) => entry.question.trim() && entry.answer.trim())
    .map((entry) => `- ${entry.question.trim()} → ${entry.answer.trim()}`);
  if (lines.length === 0) return goal.trim();
  return [goal.trim(), '', 'Answers the user already gave:', ...lines].join('\n');
}

export function buildFlowAssessPrompt(goal: string): string {
  return [
    'You are a capability assessor for "Yobi", a desktop automation app.',
    'A Yobi flow is a TRIGGER plus a list of steps, each step running one SKILL. Below is every',
    'trigger and every skill Yobi has. Decide what the user request needs, and whether Yobi',
    'covers it at all.',
    '',
    'OUTPUT RULES (critical):',
    '- Output ONLY the JSON object. No prose, no explanation, no markdown code fences.',
    '- Shape:',
    '{',
    '  "skills": [ ...skill names, spelled exactly as below... ],',
    '  "trigger": "cron" | "hotkey" | "bot" | "chat" | "system" | "file" | "message" | "manual",',
    '  "outline": [ ...3-8 short steps describing what the flow will do, in order... ],',
    '  "gaps": [ ...parts of the request no trigger or skill can do; [] when there are none... ],',
    '  "questions": [ ...what you would have to invent a value for; [] when nothing is missing... ],',
    '  "verdict": "full" | "partial" | "none"',
    '}',
    '- "skills": ONLY names from the list below — never invent one. Include every skill the flow',
    '  needs in order to fetch, transform and deliver its result. You may omit loop / if / stop and',
    '  the other control-flow skills; they are always available and are added for you.',
    '- "trigger": pick the one that matches how the request says the flow should START. Anything',
    '  about timing or repetition ("every minute", "each morning", "hourly") is "cron" — Yobi runs',
    '  those itself. Never report scheduling, repetition or background running as a gap.',
    '- "outline" describes the FLOW, not your reasoning: one line per meaningful step. When the',
    '  trigger is "cron", say the schedule in the first line so the user can check it.',
    `- "questions": ask ONLY for a value a skill above cannot run without and the request does not`,
    '  give — which feed, which mail recipient, which folder, which report. At most',
    `  ${MAX_ASSESS_QUESTIONS}, each one short and answerable in a line. Asking is expensive: it stops the build and`,
    '  puts the work back on the user, so ask only where inventing a value would send mail to the',
    '  wrong person or read the wrong source.',
    '- Anything with a safe default is NOT a question. The schedule, the trigger, the AI provider,',
    '  the wording of a summary, how many items to process: choose sensibly and say so in "outline".',
    '- Who receives a Telegram or LINE message is NOT a question either: Yobi matches it against the',
    '  chats the user paired. Never ask for a bot token, a chat ID or a password — Yobi has them.',
    '- "questions" is [] whenever the request already names what it acts on. That is the common',
    '  case, and it is the one that must not be slowed down.',
    '- "gaps" and "questions" are different: a gap is something Yobi CANNOT do, a question is',
    '  something it can do as soon as the user says which one. Never report the same thing as both.',
    '- "verdict": "full" when Yobi covers the whole request, "partial" when a flow can be built',
    '  but part of the request is left out, "none" when no useful flow can be built at all.',
    '- A missing value is not a reason for "partial" or "none" — ask for it in "questions" and',
    '  judge the verdict as though the answer were already given.',
    '- Judge ONLY against the triggers and skills below. Never refuse on a belief about what the',
    '  app cannot do that is not stated here.',
    '- When the request below ends with answers the user has already given, "questions" MUST be []',
    '  — they have answered once and asking again is the same as not having listened.',
    '- Write "outline", "gaps" and "questions" in the SAME language as the user request.',
    '',
    'TRIGGERS — how a flow starts:',
    ...TRIGGER_BRIEFS,
    '',
    'SKILLS — what a flow does:',
    buildSkillIndex(),
    '',
    'EXAMPLE (request: "every morning summarize my RSS feed and send it to Telegram" — the',
    'schedule and the AI are decided for the user, but which feed is theirs to say):',
    ASSESS_EXAMPLE,
    '',
    'USER REQUEST:',
    // Already carries the answers when there are any: they are the user's words too, so they
    // belong inside this block. Only a RULE after them would be one their text could talk over.
    goal.trim(),
  ].join('\n');
}

/** The worked example in the generation prompt; it must pass our own flow validation. */
export const EXAMPLE_FLOW_JSON = JSON.stringify(
  {
    name: 'RSS Digest to Telegram',
    description: 'Summarize each new RSS article and send it to Telegram on weekday mornings.',
    trigger: { type: 'cron', cronExpression: '0 8 * * 1-5' },
    steps: [
      { type: 'rss', label: 'Fetch feed', config: { url: 'https://www.engadget.com/rss.xml' }, outputKey: 'rss_1' },
      { type: 'stop', label: 'Stop if nothing new', config: { value: '{{rss_1}}' }, outputKey: '' },
      { type: 'loop', label: 'For each new article', config: { input: '{{rss_1}}', loopVar: 'item', limitIterations: 'true', maxIterations: '5' }, outputKey: 'loop_1' },
      { type: 'browser', label: 'Fetch article', config: { url: '{{item.link}}', includeImage: 'true', emitFailFlag: 'true' }, outputKey: 'browser_1' },
      { type: 'if', label: 'Skip if empty', config: { left: '{{browser_1}}', operator: 'is_empty', right: '' }, outputKey: '' },
      { type: 'continue', label: 'Next article', config: {}, outputKey: '' },
      { type: 'end_if', label: 'End If', config: {}, outputKey: '' },
      { type: 'llm', label: 'Summarize', config: { prompt: 'Summarize this article as a short briefing.\n\nTitle: {{item.title}}\nLink: {{item.link}}\n\n{{browser_1}}', provider: '', emitFailFlag: 'true' }, outputKey: 'llm_1' },
      { type: 'if', label: 'Skip if the LLM failed', config: { left: '{{llm_1.isFailed}}', operator: 'equals', right: '1' }, outputKey: '' },
      { type: 'continue', label: 'Next article', config: {}, outputKey: '' },
      { type: 'end_if', label: 'End If', config: {}, outputKey: '' },
      { type: 'bot', label: 'Send to Telegram', config: { message: '{{llm_1}}', platform: 'telegram', chatIds: 'me', attachment: '{{browser_1.image}}', emitFailFlag: 'true' }, outputKey: 'bot_1' },
      { type: 'end_loop', label: 'End Loop', config: {}, outputKey: '' },
    ],
  },
  null,
  2,
);

/**
 * The compiler's rules, from the output contract to the last RULES line — everything a generation
 * and a revision share. `edit` changes only the lines that would contradict a revision: a new flow
 * carries no ids, a revised one keeps its steps' ids, and "include only what the request needs"
 * would invite the model to drop the steps a change never mentioned.
 */
export function flowCompilerRules(
  skills: readonly string[],
  triggerHint: string | undefined,
  mode: 'create' | 'edit',
  now: Date = new Date(),
): string[] {
  const edit = mode === 'edit';
  const selected = resolveSelectedSkills(skills);
  const selectedSet = new Set<SkillType>(selected);
  const skillLines = SKILL_SPECS.filter((spec) => selectedSet.has(spec.type)).map(renderSkillLine).join('\n');
  const request = edit ? 'the change request' : 'the user request';
  return [
    'OUTPUT RULES (critical):',
    '- Output ONLY the JSON object. No prose, no explanation, no markdown code fences.',
    edit
      ? '- Do NOT include the flow\'s own "id", "createdAt" or "updatedAt". DO keep each existing step\'s "id" (see EDIT RULES).'
      : '- Do NOT include "id", "createdAt", or "updatedAt" — they are assigned by the app.',
    '- Every value inside every step "config" object MUST be a string (use "true"/"false", not booleans).',
    '',
    'JSON SHAPE:',
    '{',
    '  "name": string,                // short flow name',
    '  "description": string,         // one sentence',
    '  "trigger": { "type": "manual" | "hotkey" | "cron" | "bot" | "chat" | "system" | "file" | "message", ... },',
    '  "extraTriggers": [ { ...same shape as trigger... } ],  // OPTIONAL — omit unless the flow needs several triggers',
    edit
      ? '  "steps": [ { "id": string (existing steps only), "type": <skill>, "label": string, "config": { ... }, "outputKey": string }, ... ]'
      : '  "steps": [ { "type": <skill>, "label": string, "config": { ... }, "outputKey": string }, ... ]',
    '}',
    '',
    'TRIGGER:',
    '- manual: {"type":"manual"} (default when unsure)',
    '- hotkey: {"type":"hotkey","keys":"CommandOrControl+Shift+Y"}  (modifiers CommandOrControl/Alt/Shift/Super joined by "+" plus ONE key, or a bare media/volume/function key; pick an uncommon combo)',
    '- cron:   {"type":"cron","cronExpression":"0 8 * * 1-5"}  (5-field cron: minute hour day-of-month month day-of-week; optional LEADING seconds field; day-of-month "L" = month end; avoid uneven steps like "*/7")',
    `- once:   {"type":"cron","runAt":"YYYY-MM-DD HH:mm"}  (runs ONCE, local time after NOW: ${formatLocalMoment(now)})`,
    '- bot:    {"type":"bot","botCommand":"my_cmd","botCommandDescription":"...","botInputVariable":"input"}  (a Telegram /command)',
    '- chat:   {"type":"chat","chatCommand":"my_cmd","chatCommandDescription":"...","chatInputVariable":"input"}  (an in-app chat /command)',
    '- file:   {"type":"file","watchFolder":"~/Downloads","watchPattern":"*.pdf"}  (runs once per NEW file there)',
    '- system: {"type":"system","systemEvent":"signin"}  (signin = logs in or unlocks; startup = app starts; resume, unlock, lock)',
    '- message: {"type":"message","messagePlatform":"lineSelf","messageChats":["Family"]}  (LINE chats on this PC; "telegram" = groups the bot is in; seeds {{message}} and its .text .from .chat .files (attachment paths))',
    'Infer the trigger from the request (e.g. "every morning at 8" -> cron "0 8 * * *").',
    ...(triggerHint
      ? [`- The assessment already chose "${triggerHint}" for this request; use it unless the request plainly contradicts it.`]
      : []),
    '- botCommand/chatCommand grammar: start with a lowercase letter, then only a-z 0-9 _, max 32 chars, no leading "/" (e.g. "daily_digest").',
    '- A bot/chat trigger seeds the user\'s argument text as botInputVariable/chatInputVariable (default {{input}}); a bot trigger also exposes {{bot.triggerChatId}} (the sender\'s chat, for a bot step\'s chatIds) and {{bot.triggerUserId}}.',
    '- A hotkey trigger seeds {{selection}} (the text selected in the foreground app at the press; empty if none) for "select text, press keys" flows, never {{input}}.',
    '- cron/system/manual triggers seed NO input variable — such a flow must start from a data-producing step (rss, browser, clipboard, …), never from {{input}} or {{selection}}.',
    '- Multiple triggers: keep the primary in "trigger" and put the rest in "extraTriggers" — e.g. a cron PLUS a chat command.',
    '',
    'STEPS — these skills were selected for this request; use ONLY these:',
    skillLines,
    ...renderNotes(selected),
    '',
    'RULES:',
    '- "outputKey" is a unique snake_case id (e.g. "rss_1", "llm_1"); reference a prior step output with {{outputKey}}.',
    '- Each step\'s OUTPUT (above) states exactly what {{outputKey}} resolves to — match a downstream reference to that shape (a JSON array → loop it; a plain string → use it directly).',
    '- Built-in variables: {{clipboard}} (clipboard text snapshotted at flow start), {{timestamp}} (ISO-8601 UTC time at flow start), {{flow.name}}, and — hotkey triggers ONLY — {{selection}}. Loop body: {{item}}, {{item.<field>}} (or the custom loopVar name).',
    '- Sub-variables: some steps also expose {{outputKey.field}} extras (see each skill\'s OUTPUT, e.g. {{yt_1.title}}, {{weather_1.temp}}, {{stock_1.price}}); only reference the sub-variables named in that skill\'s OUTPUT. Exception: every field of an object LOOP item is available as {{<loopVar>.<field>}}.',
    '- Any other {{variable}} is INVALID: an unknown or misspelled reference silently resolves to "" at runtime, and the app rejects flows that contain one — use only variables defined above or produced by an EARLIER step.',
    '- {{file}} is the latest file: a file trigger seeds it (and {{file.name}}) with the new file; capture, file_write, file_download, share or llm export replaces it. capture, file_write and file_download have no outputKey: send or delete their file via {{file}}, never an outputKey. An earlier share or llm export: {{share_1.path}}, {{llm_1.pdf}}.',
    '- Failure branching: a step with emitFailFlag="true" (llm, browser, browser_js, bot, research) sets {{outputKey.isFailed}}="0" on success or "1" on failure and continues instead of aborting — gate later steps with an "if" on {{outputKey.isFailed}}.',
    '- Skills marked [no outputKey] must use "outputKey": "".',
    '- Every "loop" needs a matching "end_loop" later; every "if" needs a matching "end_if" (blocks may nest).',
    '- Every config value is a PLAIN string. Never use markdown: URLs must be bare like "https://example.com/feed", NOT "[https://example.com/feed](https://example.com/feed)".',
    `- Write "name", "description", every step "label", and user-facing text (llm prompts, notify/bot/email messages) in the SAME language as ${request} below.`,
    edit
      ? '- Keep the flow correct; every step the change does not touch stays as it is.'
      : '- Keep the flow minimal and correct; only include steps the request needs.',
  ];
}

export function buildFlowGenerationPrompt(
  description: string,
  skills: readonly string[],
  triggerHint?: string,
): string {
  return [
    'You are a flow compiler for "Yobi", a desktop automation app.',
    'Convert the user request below into ONE Yobi flow expressed as strict JSON.',
    '',
    ...flowCompilerRules(skills, triggerHint, 'create'),
    '',
    'EXAMPLE — it shows the SHAPE of a flow and may name skills that are not in your list above;',
    'copy its structure, not its steps (request: "every weekday at 8am summarize my RSS feed and send it to me on Telegram"):',
    EXAMPLE_FLOW_JSON,
    '',
    'USER REQUEST:',
    description.trim(),
  ].join('\n');
}

/**
 * Ask again after a rejected assessment. Same shape as `buildFlowRepairPrompt`: what was wrong,
 * what was said, then the whole original prompt — so the retry still ends with the user request
 * and still carries every rule, rather than being a bare "that was not JSON, try again" that has
 * lost the skill list it was supposed to choose from.
 */
export function buildFlowAssessRepairPrompt(
  goal: string,
  previousResponse: string,
  error: string,
  excerptMax: number = REPAIR_EXCERPT_MAX_CHARS,
): string {
  return [
    'Your previous attempt at this assessment was REJECTED.',
    `Validation error: ${error}`,
    '',
    'Your previous output (for reference — do not repeat its mistake):',
    repairExcerpt(previousResponse, Math.min(excerptMax, ASSESS_REPAIR_EXCERPT_MAX_CHARS)),
    '',
    'Answer again, obeying ALL of these rules. Output the JSON object and nothing else — no',
    'greeting, no explanation, no markdown code fence:',
    '',
    buildFlowAssessPrompt(goal),
  ].join('\n');
}

export function buildFlowRepairPrompt(
  description: string,
  skills: readonly string[],
  previousResponse: string,
  error: string,
  triggerHint?: string,
  excerptMax: number = REPAIR_EXCERPT_MAX_CHARS,
): string {
  return [
    'Your previous attempt to produce a Yobi flow JSON was REJECTED.',
    `Validation error: ${error}`,
    '',
    'Your previous output (for reference — do not repeat its mistake):',
    repairExcerpt(previousResponse, excerptMax),
    '',
    'Produce a corrected flow that fixes the error above and obeys ALL of these rules:',
    '',
    buildFlowGenerationPrompt(description, skills, triggerHint),
  ].join('\n');
}
