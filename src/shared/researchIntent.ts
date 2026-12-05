import { instructionLines, intentView, negatedBefore } from './intentText';
import type { SearchMode } from './types';

const SEARCH_MODES: ReadonlySet<string> = new Set<SearchMode>(['quick', 'standard', 'deep']);

export function researchLabel(depth: string | undefined, t: (key: string) => string): string | null {
  return depth && SEARCH_MODES.has(depth) ? t(`agent.trace.tool.research.${depth}`) : null;
}

const DETAIL_OBJECT = '(?:地|的)?\s*(?:研究|分析|調查|调查|報告|报告|比較|比较|比對|比对|介紹|介绍|說明|说明|解釋|解释|整理|評估|评估|評測|评测|測評|测评|查|搜|找|了解|探討|探讨)';

const DEPTH_PHRASES: readonly RegExp[] = [
  /深入(?![淺浅人])|深度(?:研究|分析|調查|调查|報告|报告)|全面(?:研究|分析|調查|调查|了解|比較|比较)|徹底|彻底/g,
  new RegExp(`(?:詳細|详细|詳盡|详尽)${DETAIL_OBJECT}`, 'g'),
  /完整(?:的)?(?:研究|分析|介紹|介绍|報告|报告|說明|说明|調查|调查|整理)/g,
  /(?:比較|比较)(?:一下)?\s*(?:不同|各|兩|两|三|幾|几|這些|这些|他們|它們|它们|彼此|差異|差异|優缺|优缺|異同|异同|哪)/g,
  /(?:做|作)(?:個|个|一個|一个)?(?:比較|比较)|(?:對比|对比)(?![度色])|異同|异同|各方說法|各方说法|多方(?:來源|来源|說法|说法|比對|比对)|交叉(?:比對|比对|驗證|验证)/g,
  /查證|查证|核實|核实|查核|fact[\s-]?check/gi,
  /(?<![a-z])(?:in[\s-]depth|deep(?:ly)?\s+(?:research|dive|analysis|look)|thorough(?:ly)?|comprehensive(?:ly)?|cross[\s-]check)(?![a-z])/gi,
  /(?<![a-z])detailed\s+(?:research|analysis|report|review|comparison|look|overview|breakdown|investigation|study)(?![a-z])/gi,
  /(?:^|[.!?;:\n]\s*|(?<![a-z])(?:please|pls|can you|could you|would you|will you|help me|i want you to|i need you to|i'd like you to|let's|let us)\s+)compare(?![a-z])/gim,
  /(?<![a-z])comparison\s+(?:of|between)(?![a-z])/gi,
];

const DETAIL_THING = '(?:的)?\\s*(?:資料|资料|資訊|资讯|信息|內容|内容|規格|规格|情況|情况|過程|过程|步驟|步骤|細節|细节|解說|解说|教學|教学|版)';

const DETAIL_PHRASES: readonly RegExp[] = [
  /(?:詳細|详细|詳盡|详尽)(?:一點|一点|點|点|一些|些)|(?:更|再)(?:詳細|详细|詳盡|详尽)/g,
  new RegExp(`(?:詳細|详细|詳盡|详尽)${DETAIL_THING}`, 'g'),
  /(?:更多|多一點|多一点|多一些|多點|多点|補充|补充)(?:的)?(?:細節|细节)/g,
  /(?<![a-z])in\s+(?:more|greater|full|further|much\s+more)\s+detail(?![a-z])/gi,
  /(?<![a-z])(?:explain|describe|tell\s+me|talk\s+about|cover|discuss|go\s+over|walk\s+me\s+through|break\s+down|outline|answer)(?![a-z])[^.!?\n]{0,80}?(?<![a-z])in\s+detail(?![a-z])/gi,
  /(?<![a-z])(?:more|further)\s+details?(?![a-z])|(?<![a-z])more\s+detailed(?![a-z])/gi,
  /(?<![a-z])detailed\s+(?:explanation|answer|description|summary|guide|account|rundown|walkthrough|info|information|specs?|specifications|instructions|steps|version)(?![a-z])/gi,
  /(?<![a-z])(?:elaborate\s+on|(?:please|can\s+you|could\s+you)\s+elaborate|go\s+into\s+(?:more\s+)?detail)(?![a-z])/gi,
];

const MAX_REQUEST_CHARS = 400;

export interface ResearchDepth {
  asked: boolean;
  detail?: boolean;
  deepAvailable: boolean;
  researched?: boolean;
  digAvailable?: boolean;
}

export function researchDepthFor(depth: ResearchDepth, written: string): string {
  if (depth.asked) return depth.deepAvailable ? 'deep' : 'standard';
  if (depth.detail === true) return 'standard';
  if (written !== 'deep' && written !== 'standard') return written;
  return depth.researched === true && depth.digAvailable !== false ? 'standard' : 'quick';
}

function requests(text: string, phrases: readonly RegExp[]): boolean {
  const haystack = instructionLines(intentView(text).stripped, MAX_REQUEST_CHARS);
  if (!haystack) return false;
  return phrases.some((pattern) =>
    [...haystack.matchAll(pattern)].some((match) => !negatedBefore(haystack, match.index ?? 0)));
}

export function asksForDeepResearch(text: string): boolean {
  return requests(text, DEPTH_PHRASES);
}

export function asksForDetail(text: string): boolean {
  return requests(text, DETAIL_PHRASES);
}
