import { instructionLines, intentView, negatedBefore } from './intentText';
import type { SearchMode } from './types';

const SEARCH_MODES: ReadonlySet<string> = new Set<SearchMode>(['quick', 'standard', 'deep']);

/**
 * What a research call is called at the depth it ran at, wherever it is shown — the app's trace
 * and a bot's progress line alike. A quick one is a web search with an answer, not "research".
 * Null for a depth it does not know.
 */
export function researchLabel(depth: string | undefined, t: (key: string) => string): string | null {
  return depth && SEARCH_MODES.has(depth) ? t(`agent.trace.tool.research.${depth}`) : null;
}

/** What the Chinese "detailed" must describe to ask for research rather than name a thing (a detailed address). */
const DETAIL_OBJECT = '(?:地|的)?\s*(?:研究|分析|調查|调查|報告|报告|比較|比较|比對|比对|介紹|介绍|說明|说明|解釋|解释|整理|評估|评估|評測|评测|測評|测评|查|搜|找|了解|探討|探讨)';

/**
 * Whether the user's own words ask for in-depth research, which makes the run's first `/agent`
 * research a DEEP one (sub-questions, a planner, minutes of the run; see `ResearchDepth`). Read
 * from the user's text, not the model's: a model may pick `quick` even when asked to go deep.
 * A false hit costs those minutes, a miss a shallower answer, so a word counts only as a request:
 * In Chinese, "compare" is also an everyday adverb, so it counts only when something is being
 * compared; "detailed" only on research words (not "detailed address"), "contrast" not as in
 * "contrast ratio", English compare only as a request to compare (not "compared to yesterday"); a
 * negated hit ("no need to go deep") never.
 * Code and quoted lines never count.
 */
const DEPTH_PHRASES: readonly RegExp[] = [
  /深入(?![淺浅人])|深度(?:研究|分析|調查|调查|報告|报告)|全面(?:研究|分析|調查|调查|了解|比較|比较)|徹底|彻底/g,
  new RegExp(`(?:詳細|详细|詳盡|详尽)${DETAIL_OBJECT}`, 'g'),
  /完整(?:的)?(?:研究|分析|介紹|介绍|報告|报告|說明|说明|調查|调查|整理)/g,
  /(?:比較|比较)(?:一下)?\s*(?:不同|各|兩|两|三|幾|几|這些|这些|他們|它們|它们|彼此|差異|差异|優缺|优缺|異同|异同|哪)/g,
  /(?:做|作)(?:個|个|一個|一个)?(?:比較|比较)|(?:對比|对比)(?![度色])|異同|异同|各方說法|各方说法|多方(?:來源|来源|說法|说法|比對|比对)|交叉(?:比對|比对|驗證|验证)/g,
  /查證|查证|核實|核实|查核|fact[\s-]?check/gi,
  /(?<![a-z])(?:in[\s-]depth|deep(?:ly)?\s+(?:research|dive|analysis|look)|thorough(?:ly)?|comprehensive(?:ly)?|cross[\s-]check)(?![a-z])/gi,
  /(?<![a-z])detailed\s+(?:research|analysis|report|review|comparison|look|overview|breakdown|investigation|study)(?![a-z])/gi,
  // Compare as a request: opening a sentence or after "please", "can you", "help me"…
  /(?:^|[.!?;:\n]\s*|(?<![a-z])(?:please|pls|can you|could you|would you|will you|help me|i want you to|i need you to|i'd like you to|let's|let us)\s+)compare(?![a-z])/gim,
  /(?<![a-z])comparison\s+(?:of|between)(?![a-z])/gi,
];

/**
 * Past this length a message is mostly pasted material: it is read only where "research the
 * article below in depth" or "summarize this" sits (`instructionLines`), so "in-depth" inside an
 * unfenced pasted article does not force a deep research.
 */
const MAX_REQUEST_CHARS = 400;

/**
 * A run's research depth, decided by the user's own words, never the model's: a model may write
 * "deep" or "quick" whatever it was asked. When the user asked for depth, the run's first research
 * is a deep one and the rest are standard — a deep research already splits the question, and a
 * second one would spend minutes of the run's budget on it again.
 */
export interface ResearchDepth {
  /** The user's words asked for depth. */
  asked: boolean;
  /** No research of this run has gone deep yet. */
  deepAvailable: boolean;
}

export function researchDepthFor(depth: ResearchDepth, written: string): string {
  if (!depth.asked) return written === 'deep' ? 'standard' : written;
  return depth.deepAvailable ? 'deep' : 'standard';
}

export function asksForDeepResearch(text: string): boolean {
  const haystack = instructionLines(intentView(text).stripped, MAX_REQUEST_CHARS);
  if (!haystack) return false;
  return DEPTH_PHRASES.some((pattern) =>
    [...haystack.matchAll(pattern)].some((match) => !negatedBefore(haystack, match.index ?? 0)));
}
