import type { SkillType } from './types';

export const FLOW_ERROR_REASONS = [
  'timeout',
  'network',
  'auth',
  'http',
  'recipient',
  'not_found',
  'parse',
  'script',
  'input',
  'blocked',
  'other',
] as const;

export type FlowErrorReason = (typeof FLOW_ERROR_REASONS)[number];

const SCRIPT_SKILLS = new Set<SkillType>(['js', 'browser_js', 'shell', 'run']);

const NO_SIGN_IN_SKILLS = new Set<SkillType>(['rss', 'ptt_board']);

const REASON_PATTERNS: ReadonlyArray<readonly [FlowErrorReason, RegExp]> = [
  ['recipient', /chat not found|bot was blocked by the user|bot was kicked|bot is not a member|user is deactivated/i],
  ['blocked', /cloudflare|captcha|verification challenge|are you a robot|access denied|sandbox|not allowed|outside the allowed|blocked by|ssrf|private address|loopback address/i],
  ['auth', /\b(401|403)\b|unauthorized|forbidden|permission denied|sign in|signed out|not logged in|login required|invalid api key|api key not valid|credential|token (has )?expired/i],
  ['not_found', /\b404\b|no (items|results|matches|entries|transcript|content|text|data)\b|not found|no such|nothing matched|no matching|selector|empty (result|response|page|feed)|returned nothing/i],
  ['http', /\bhttp\s*[45]\d{2}\b|status(?: code)?\s*[45]\d{2}|\b(429|500|502|503|504)\b|rate limit|too many requests|quota|over capacity|model is (not available|overloaded)/i],
  ['timeout', /timed[ _-]?out|timeout|etimedout|esockettimedout|deadline exceeded/i],
  ['network', /err_[a-z_]+|enotfound|econnrefused|econnreset|econnaborted|eai_again|ehostunreach|enetunreach|epipe|network error|failed to fetch|fetch failed|socket hang up|dns|unable to (connect|reach)|no internet/i],
  ['parse', /\bjson\b|\bxml\b|unexpected token|unexpected end of|malformed|invalid (json|xml|rss|feed|response)|could not parse|failed to parse/i],
  ['script', /exit code|exited with|non-?zero|referenceerror|typeerror|syntaxerror|rangeerror|is not a function|is not defined|cannot read (property|properties)|command failed|script (error|failed)/i],
  ['input', /required|is missing|missing \w+|is empty|no (url|path|file|recipient|target|query|prompt) /i],
];

export function summarizeFlowError(message: string | undefined, maxChars = 300): string {
  const text = (message ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1).trimEnd()}\u2026`;
}

export function classifyFlowError(type: SkillType, message: string | undefined): FlowErrorReason {
  const text = (message ?? '').trim();
  if (!text) return SCRIPT_SKILLS.has(type) ? 'script' : 'other';
  for (const [reason, pattern] of REASON_PATTERNS) {
    if (!pattern.test(text)) continue;
    return reason === 'auth' && NO_SIGN_IN_SKILLS.has(type) ? 'blocked' : reason;
  }
  return SCRIPT_SKILLS.has(type) ? 'script' : 'other';
}
