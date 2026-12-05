import { runByokCompletion } from '../providers/byokClient';
import { yieldRunSlot } from '../flow/flowQueue';
import { fenceUntrusted } from '../../shared/promptFencing';
import { extractJsonFromLlmResponse } from '../../shared/llmJsonExtract';
import { sendLog } from '../helpers';
import { planQuery } from './router';
import { MAX_PLAN_QUERIES } from './types';
import { languageForLocale, runWorkerCompletion } from './synthesize';
import type { QueryPlan, TemporalFilter } from './types';

export const PLANNER_DEADLINE_MS = 6_000;
export const QUICK_PLANNER_DEADLINE_MS = 3_000;
const WEB_PLANNER_TIMEOUT_MS = 90_000;

async function runPlanner(
  query: string,
  locale: string,
  history: string,
  complete: (prompt: string) => Promise<string>,
): Promise<QueryPlan> {
  const heuristic = planQuery(query);
  try {
    const response = await complete(buildPlannerPrompt(query, locale, history));
    const parsed = parsePlan(response);
    if (parsed) {
      if (history && !parsed.resolved) {
        sendLog('🔎 [Search] planner returned no rewrite — ranking against the sentence as typed');
      }
      return {
        temporal: parsed.temporal ?? heuristic.temporal,
        queries: parsed.queries,
        ...(history && parsed.resolved ? { resolved: parsed.resolved } : {}),
      };
    }
    sendLog('🔎 [Search] planner response unparseable — using heuristic plan');
  } catch (err) {
    sendLog(`🔎 [Search] planner failed (${err instanceof Error ? err.message : String(err)}) — using heuristic plan`);
  }
  return heuristic;
}

export function planQueryLlm(
  query: string,
  targetUrl: string,
  locale: string,
  history = '',
  quick = false,
): Promise<QueryPlan> {
  const deadlineMs = quick ? QUICK_PLANNER_DEADLINE_MS : PLANNER_DEADLINE_MS;
  return runPlanner(query, locale, history, async (prompt) => {
    const { response } = await yieldRunSlot(() => runByokCompletion(
      targetUrl, prompt, deadlineMs, AbortSignal.timeout(deadlineMs),
    ));
    return response;
  });
}

export function planQueryWeb(
  query: string,
  targetUrl: string,
  locale: string,
  history: string,
): Promise<QueryPlan> {
  return runPlanner(query, locale, history, (prompt) =>
    runWorkerCompletion(prompt, targetUrl, WEB_PLANNER_TIMEOUT_MS, 'planner'));
}

export function historySection(history: string): string[] {
  if (!history) return [];
  return [
    '',
    'EARLIER CONVERSATION IN THIS CHAT:',
    fenceUntrusted('conversation', history),
    'The request below is the user\'s NEXT message in that conversation. It may be a follow-up',
    'that never names its own subject — resolve any pronoun, "the second one" or unsaid topic',
    'from the conversation above. A search engine sees only the queries you write, nothing else.',
  ];
}

export const TEMPORAL_RULE: readonly string[] = [
  '- temporal: a filter that hides every page older than the period. Use "day"/"week"/"month" only',
  '  for news or events of a period (today, this week, recent announcements). Products, specs,',
  '  prices, rankings and "latest model/version" questions use "none": their official pages are older.',
];

function buildPlannerPrompt(query: string, locale: string, history: string): string {
  const language = languageForLocale(locale);
  return [
    'You plan web searches. Read the user request and return ONLY a JSON object, no prose, no code fence:',
    history
      ? '{"temporal":"day"|"week"|"month"|"none","queries":["...","..."],"resolved":"..."}'
      : '{"temporal":"day"|"week"|"month"|"none","queries":["...","..."]}',
    ...TEMPORAL_RULE,
    `- queries: 2-3 concrete search-engine queries. Include one refined in the user's language (${language}),`,
    '  one English variant, and optionally one from a different angle. Strip filler words; keep proper nouns.',
    ...(history
      ? [
          `- resolved: the request rewritten as ONE self-contained question in ${language}, with every`,
          '  pronoun and unsaid subject replaced by what it refers to. Someone who never saw the',
          '  conversation must be able to answer it. Keep the user\'s own question — do not widen it.',
        ]
      : []),
    ...historySection(history),
    '',
    'THE REQUEST TO PLAN FOR:',
    fenceUntrusted('request', query),
  ].join('\n');
}

interface ParsedPlan {
  temporal?: TemporalFilter;
  queries: string[];
  resolved?: string;
}

function stripAutoLinks(text: string): string {
  return text.replace(/\[([^\]\n]+)\]\((\S+?)\)/g, (match, label: string, href: string) =>
    (label === href || label === href.replace(/\/$/, '') ? href : match));
}

export function cleanField(text: string): string {
  return stripAutoLinks(text).trim();
}

function parsePlan(raw: string): ParsedPlan | null {
  const parsed = extractJsonFromLlmResponse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;

  const queries = Array.isArray(obj.queries)
    ? obj.queries.filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
        .map(cleanField)
        .filter((q) => q.length > 0)
        .slice(0, MAX_PLAN_QUERIES)
    : [];
  if (queries.length === 0) return null;

  const temporal: TemporalFilter | undefined =
    obj.temporal === 'day' || obj.temporal === 'week' || obj.temporal === 'month' || obj.temporal === 'none'
      ? obj.temporal
      : undefined;
  const resolved = typeof obj.resolved === 'string' ? cleanField(obj.resolved) : '';
  return { temporal, queries, ...(resolved ? { resolved } : {}) };
}
