import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { getLanguageDir, getUserLanguageDir } from './files';
import { fillTemplate } from '../shared/fillTemplate';
import { MAP_REPORT_PROMPT_TOO_LONG } from '../shared/mapReviewsPrompt';
import { formatResetTime, parseClaudeUsageLimit } from './providers/claudeUsageLimit';
import { CLAUDE_BUSY, CLAUDE_LEFT_CONVERSATION } from './providers/claudeReadScript';
import { DEEPSEEK_SEND_REFUSED } from './providers/deepseekReadScript';
import { parseGeminiPromptTooLong } from './providers/geminiPromptTooLong';
import { GEMINI_SIGNED_OUT_PROMPT_CAP } from './providers/geminiSignInState';
import { WORKER_WINDOW_UNAVAILABLE } from './workerWindowError';
import { PRIVATE_ADDRESS_REFUSAL } from './net/publicWebScope';
import { ATTACHMENT_HAS_NUL, ATTACHMENT_NETWORK_PATH, ATTACHMENT_OUTSIDE_OUTPUT } from './attachmentGuard';
import { NATIVE_CORE_UNAVAILABLE_TEXT } from './line/nativeContract';
import {
  LINE_ALBUMS_TOKEN_TEXT, LINE_FIREWALL_BLOCKED_TEXT, LINE_LOGIN_ENDED_TEXT, LINE_LOGIN_TOO_SOON_TEXT, LINE_NOTES_TOKEN_TEXT, LINE_PC_OFF_TEXT, LINE_UNAVAILABLE_TEXT,
} from './line/errors';
import { lineCoreShipped } from './line/linePlatform';
import { classifySendFailure } from './botDirectory/state';
import { NOTHING_SENT } from './botChat/partlySent';
import { LINE_CHAT_KEY_MISSING_TEXT, LINE_GROUP_KEY_MISSING_TEXT, LINE_SEALING_OFF_TEXT } from './line/sendKeyErrors';
import { QUEUE_CANCELLED } from './flow/flowQueue';
import { parseFlowRequestTooLong, parseFlowTooLongToRevise } from './flow/flowBuildTooLong';
import { mtprotoErrorKey } from './telegram/mtproto/errors';
import { TELEGRAM_LARGE_UPLOAD_FAILED, TELEGRAM_LARGE_UPLOAD_NOT_READY } from './telegram/largeUploadError';
import {
  MCP_AUTH_CANCELLED,
  MCP_AUTH_DENIED_PREFIX,
  MCP_AUTH_MISSING_CODE,
  MCP_AUTH_STATE_MISMATCH,
  MCP_AUTH_TIMED_OUT,
  MCP_INVALID_URL_PREFIX,
  MCP_SERVER_NOT_FOUND,
  MCP_UNAVAILABLE,
  MCP_UNKNOWN_BUILTIN,
  MCP_UNKNOWN_SERVER,
  MCP_URL_NEEDS_HTTPS,
} from './mcp/mcpErrors';
import { parseUploadFailure } from './providers/fileDrop';
import type { PromptPreferences, Provider } from '../shared/types';
import { BYOK_IMAGE_PROVIDER_LABELS, PROVIDER_ATTACHMENT_POLICIES, PROVIDER_LABELS } from '../shared/types';
import { megabytesLabel } from '../shared/attachmentFormats';
import { isValidLocaleTag } from '../shared/localeLanguage';

export { isValidLocaleTag };

let langCache: Record<string, string> = {};
let enCache: Record<string, string> = {};

export function getLangCache(): Record<string, string> {
  return langCache;
}

export function setLangCache(data: Record<string, string>): void {
  langCache = data;
}

export function getEnCache(): Record<string, string> {
  return enCache;
}

export function setEnCache(data: Record<string, string>): void {
  enCache = data;
}

interface CachedPack {
  mtimeMs: number;
  data: Record<string, string>;
}

const packCache = new Map<string, CachedPack>();

export async function loadLanguageData(lang: string): Promise<Record<string, string> | null> {
  if (!isValidLocaleTag(lang)) return null;
  for (const dir of [getUserLanguageDir(), getLanguageDir()]) {
    const file = path.join(dir, `${lang}.json`);
    try {
      const { mtimeMs } = await fs.stat(file);
      const cached = packCache.get(file);
      if (cached && cached.mtimeMs === mtimeMs) return cached.data;
      const raw = await fs.readFile(file, 'utf-8');
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const data = parsed as Record<string, string>;
        packCache.set(file, { mtimeMs, data });
        return data;
      }
    } catch {
    }
  }
  return null;
}

export function t(
  strings: Record<string, string>,
  key: string,
  vars?: Record<string, string>,
): string {
  const result = strings[key] ?? enCache[key] ?? key;
  return vars ? fillTemplate(result, vars) : result;
}

const LOGIN_REQUIRED_RE = /\b(GEMINI|CHATGPT|CLAUDE|PERPLEXITY|DEEPSEEK)_LOGIN_REQUIRED\b/;
const SITE_VERIFICATION_RE = /^(\S+) (needs) a one-time verification in Yobi on this computer|^(\S+) verification was not completed/;
const VERIFICATION_WALL_RE = /^(\S+) shows a human-verification check that cannot be answered unattended/;
const LOGIN_REQUIRED_PROVIDERS: Record<string, string> = {
  GEMINI: 'Gemini',
  CHATGPT: 'ChatGPT',
  CLAUDE: 'Claude',
  PERPLEXITY: 'Perplexity',
  DEEPSEEK: 'DeepSeek',
};

const PROVIDER_ERROR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(ChatGPT|Claude|Gemini|Perplexity|DeepSeek) automation timed out\b/, 'main.error.answerTimeout'],
  [/^Timeout: (Perplexity|DeepSeek) response stopped updating/, 'main.error.answerTimeout'],
  [/^(Gemini) is still generating but produced no visible answer/, 'main.error.answerTimeout'],
  [/^(ChatGPT|Claude|Gemini|Perplexity|DeepSeek) (?:composer )?never (?:accepted|registered)\b/, 'main.error.promptNotTaken'],
  [/^(Gemini) send button never became clickable/, 'main.error.promptNotTaken'],
  [/^(Claude|DeepSeek) send button is not available/, 'main.error.promptNotTaken'],
  [/^(Gemini) accepted the prompt but never started generating/, 'main.error.answerNotStarted'],
];

const TELEGRAM_REFUSAL_RE = /\b(?:Bad Request|Forbidden): \w/;
const TELEGRAM_REFUSAL_KEYS: Partial<Record<ReturnType<typeof classifySendFailure>, string>> = {
  blocked: 'main.error.telegramBlocked',
  deactivated: 'main.error.telegramDeactivated',
  removed: 'main.error.telegramRemoved',
  not_found: 'main.error.telegramChatNotFound',
  no_rights: 'main.error.telegramNoRights',
};
const BOT_ERROR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(Telegram|LINE PC|LINE|Discord|Slack) bot is not running\b/, 'main.error.botNotRunning'],
  [/\b(Telegram|LINE|Discord|Slack) bot is on but not connected\b/, 'main.error.botNotConnected'],
  [/\bchat the user approved is no longer paired\b/, 'main.error.botChatUnpaired'],
  [/^LINE API 429: You have reached your monthly limit\b/, 'main.error.lineMonthlyLimit'],
];
const PAGE_READ_TIMEOUT_RE = /^DOM serialization timed out after \d+s$/;
const CAPTURE_TIMEOUT_RE = /^Capture timed out after (\d+)s$/;

const AUTOMATION_FAILED_RE =/^(ChatGPT|Claude|Gemini|Perplexity|DeepSeek) automation failed: ([\s\S]*)$/;
const AUTOMATION_FAILED_KEYS: Record<string, string> = {
  ChatGPT: 'main.error.chatgptAutomationFailed',
  Claude: 'main.error.claudeAutomationFailed',
  Gemini: 'main.error.geminiAutomationFailed',
  Perplexity: 'main.error.pplxAutomationFailed',
  DeepSeek: 'main.error.deepseekAutomationFailed',
};

const MCP_EXACT_KEYS: Record<string, string> = {
  [MCP_UNAVAILABLE]: 'main.error.mcpUnavailable',
  [MCP_SERVER_NOT_FOUND]: 'main.error.mcpServerMissing',
  [MCP_UNKNOWN_SERVER]: 'main.error.mcpServerMissing',
  [MCP_UNKNOWN_BUILTIN]: 'main.error.mcpServerMissing',
  [MCP_AUTH_STATE_MISMATCH]: 'main.error.mcpAuthIncomplete',
  [MCP_AUTH_MISSING_CODE]: 'main.error.mcpAuthIncomplete',
  [MCP_AUTH_CANCELLED]: 'main.error.mcpAuthIncomplete',
  [MCP_AUTH_TIMED_OUT]: 'main.error.mcpAuthTimeout',
};

function localizeMcpError(raw: string, strings: Record<string, string>): string | null {
  const exact = MCP_EXACT_KEYS[raw];
  if (exact) return t(strings, exact);
  if (raw.startsWith(MCP_AUTH_DENIED_PREFIX)) {
    return t(strings, 'main.error.mcpAuthDenied', { error: raw.slice(MCP_AUTH_DENIED_PREFIX.length) });
  }
  if (!raw.startsWith(MCP_INVALID_URL_PREFIX)) return null;
  const detail = raw.slice(MCP_INVALID_URL_PREFIX.length);
  if (detail === MCP_URL_NEEDS_HTTPS) return t(strings, 'main.error.mcpUrlNeedsHttps');
  const blocked = /^(?:host resolves to a )?blocked address: ([^\s→]+)/.exec(detail);
  if (blocked) return t(strings, 'main.error.mcpUrlPrivate', { host: blocked[1] });
  const unresolved = /^could not resolve host: (\S+)/.exec(detail);
  if (unresolved) return t(strings, 'main.error.mcpUrlUnresolved', { host: unresolved[1] });
  return t(strings, 'main.error.mcpInvalidUrl', { error: detail });
}

const UPLOAD_PHASE_KEYS: Record<string, string> = {
  'not-signed-in': 'attach.upload.notSignedIn',
  'gems-mode': 'attach.upload.gemsMode',
  rejected: 'attach.upload.rejected',
  'unsupported-type': 'attach.upload.rejected',
  'too-large': 'attach.upload.tooLarge',
};

export function localizeUploadFailure(raw: string, strings: Record<string, string>): string | null {
  const upload = parseUploadFailure(raw);
  if (!upload) return null;
  const provider = upload.provider as Provider;
  const maxBytes = PROVIDER_ATTACHMENT_POLICIES[provider]?.maxFileBytes;
  return t(strings, UPLOAD_PHASE_KEYS[upload.phase] ?? 'attach.upload.failed', {
    provider: PROVIDER_LABELS[provider] ?? upload.provider,
    size: maxBytes ? megabytesLabel(maxBytes) : '',
  });
}

const BYOK_EMPTY_FIELD_RE = /^BYOK configuration incomplete: (API key|base URL|model) is not set(?: for "(.+)")?$/;
const BYOK_EMPTY_FIELD_KEYS: Readonly<Record<string, string>> = {
  'API key': 'main.error.byokNoKey',
  'base URL': 'main.error.byokNoUrl',
  model: 'main.error.byokNoModel',
};

function localizeKnownError(raw: string, strings: Record<string, string>): string | null {
  const exactMap: Record<string, string> = {
    [MAP_REPORT_PROMPT_TOO_LONG]: t(strings, 'linkAnalysis.error.promptTooLong'),
    'ChatGPT returned empty response': t(strings, 'main.error.chatgptEmptyResponse'),
    'ChatGPT input area not found': t(strings, 'main.error.chatgptInputNotFound'),
    'ChatGPT response block not found': t(strings, 'main.error.chatgptResponseBlockNotFound'),
    'ChatGPT response is empty': t(strings, 'main.error.chatgptResponseEmpty'),
    'Claude returned empty response': t(strings, 'main.error.claudeEmptyResponse'),
    'Gemini input area not found — is the page logged in?': t(strings, 'main.error.geminiInputNotFound'),
    'Gemini input area not found after navigation': t(strings, 'main.error.geminiInputNotFound'),
    'Clipboard interceptor returned empty text': t(strings, 'main.error.geminiClipboardEmpty'),
    'Gemini answer element present but its text was empty': t(strings, 'main.error.geminiCopyNoText'),
    'Perplexity returned empty response': t(strings, 'main.error.pplxEmptyResponse'),
    'Perplexity input area not found': t(strings, 'main.error.pplxInputNotFound'),
    'Perplexity response block not found': t(strings, 'main.error.pplxResponseBlockNotFound'),
    'Perplexity response is empty': t(strings, 'main.error.pplxResponseEmpty'),
    'Perplexity asked to sign in': t(strings, 'main.error.pplxSignInWall'),
    'DeepSeek returned empty response': t(strings, 'main.error.deepseekEmptyResponse'),
    'DeepSeek response is empty': t(strings, 'main.error.deepseekEmptyResponse'),
    'DeepSeek conversation is no longer available': t(strings, 'main.error.deepseekConversationGone'),
    'capture renderer not ready': t(strings, 'main.error.captureRendererNotReady'),
    'webp screenshot data is empty': t(strings, 'main.error.webpDataEmpty'),
    'export failed': t(strings, 'main.error.exportFailed'),
    'Image height exceeds limits. Please use PDF format.': t(strings, 'main.error.imageTooTall'),
    'BYOK provider not found — the instance may have been deleted': t(strings, 'main.error.byokInstanceMissing'),
    'BYOK group not found — it may have been deleted': t(strings, 'main.error.byokGroupMissing'),
    'BYOK group has no usable keys — add at least one key to the group': t(strings, 'main.error.byokGroupEmpty'),
    'BYOK group has no key that takes images': t(strings, 'main.error.byokNoImageKey', { providers: BYOK_IMAGE_PROVIDER_LABELS }),
    [QUEUE_CANCELLED]: t(strings, 'main.error.cancelledInQueue'),
    [ATTACHMENT_OUTSIDE_OUTPUT]: t(strings, 'main.error.attachmentOutsideOutput'),
    [ATTACHMENT_NETWORK_PATH]: t(strings, 'main.error.attachmentNetworkPath'),
    [ATTACHMENT_HAS_NUL]: t(strings, 'main.error.attachmentInvalidPath'),
    [TELEGRAM_LARGE_UPLOAD_FAILED]: t(strings, 'main.error.telegramLargeUploadFailed'),
    [TELEGRAM_LARGE_UPLOAD_NOT_READY]: t(strings, 'main.error.telegramLargeUploadNotReady'),
  };
  if (exactMap[raw]) return exactMap[raw];

  const attachment = localizeUploadFailure(raw, strings);
  if (attachment) return attachment;
  const mcp = localizeMcpError(raw, strings);
  if (mcp) return mcp;
  const upload = mtprotoErrorKey(raw);
  if (upload) return t(strings, upload.key, upload.vars);
  if (raw.startsWith(WORKER_WINDOW_UNAVAILABLE)) return t(strings, 'main.error.workerWindowUnavailable');
  if (raw.startsWith(NATIVE_CORE_UNAVAILABLE_TEXT)) return t(strings, lineCoreShipped() ? 'main.error.lineCoreUnavailable' : 'main.error.lineUnsupportedPlatform');
  if (raw.includes(LINE_UNAVAILABLE_TEXT)) return t(strings, 'main.error.lineUnsupportedPlatform');
  if (raw.includes(LINE_GROUP_KEY_MISSING_TEXT) || raw.includes(LINE_CHAT_KEY_MISSING_TEXT)) return t(strings, 'main.error.lineKeyMissing');
  if (raw.includes(LINE_SEALING_OFF_TEXT)) return t(strings, 'main.error.lineSealingOff');
  if (raw.includes(LINE_NOTES_TOKEN_TEXT)) return t(strings, 'main.error.lineNotesTokenMissing');
  if (raw.includes(LINE_ALBUMS_TOKEN_TEXT)) return t(strings, 'main.error.lineAlbumsTokenMissing');
  if (raw.includes(LINE_LOGIN_ENDED_TEXT)) return t(strings, 'main.error.lineLoginEnded');
  if (raw.includes(LINE_LOGIN_TOO_SOON_TEXT)) return t(strings, 'main.error.lineLoginTooSoon');
  if (raw.includes(LINE_PC_OFF_TEXT)) return t(strings, 'main.error.linePcOff');
  if (raw.includes(LINE_FIREWALL_BLOCKED_TEXT)) return t(strings, 'main.error.lineFirewallBlocked');
  const overChars = parseFlowRequestTooLong(raw);
  if (overChars !== null) return t(strings, 'main.error.flowRequestTooLong', { chars: overChars.toLocaleString('en-US') });
  const flowOverChars = parseFlowTooLongToRevise(raw);
  if (flowOverChars !== null) return t(strings, 'main.error.flowTooLongToRevise', { chars: flowOverChars.toLocaleString('en-US') });
  const refusal = TELEGRAM_REFUSAL_RE.test(raw) ? TELEGRAM_REFUSAL_KEYS[classifySendFailure(raw)] : undefined;
  if (refusal) return t(strings, refusal);
  for (const [pattern, key] of BOT_ERROR_PATTERNS) {
    const match = pattern.exec(raw);
    if (match) return t(strings, key, { bot: match[1] ?? '' });
  }
  if (raw.includes(PRIVATE_ADDRESS_REFUSAL)) return t(strings, 'main.error.privateAddress');
  if (PAGE_READ_TIMEOUT_RE.test(raw)) return t(strings, 'main.error.pageReadTimeout');
  const verify = SITE_VERIFICATION_RE.exec(raw);
  if (verify) {
    const key = verify[2] ? 'flow.error.siteVerificationNeeded' : 'flow.error.siteVerificationIncomplete';
    return t(strings, key, { site: verify[1] ?? verify[3] });
  }
  const wall = VERIFICATION_WALL_RE.exec(raw);
  if (wall) return t(strings, 'flow.error.verificationWall', { site: wall[1] });
  const tooLong = parseGeminiPromptTooLong(raw);
  if (tooLong) {
    const key = tooLong.limit > GEMINI_SIGNED_OUT_PROMPT_CAP ? 'main.error.geminiPromptTooLongSignedIn' : 'main.error.geminiPromptTooLong';
    return t(strings, key, { limit: tooLong.limit.toLocaleString('en-US') });
  }
  const login = LOGIN_REQUIRED_RE.exec(raw);
  if (login) return t(strings, 'main.error.loginRequired', { provider: LOGIN_REQUIRED_PROVIDERS[login[1]] });
  if (raw.startsWith('GEMINI_BOUNCED')) return t(strings, 'main.error.answerNotStarted', { provider: 'Gemini' });
  if (raw.startsWith(CLAUDE_BUSY)) return t(strings, 'main.error.claudeBusy');
  if (raw.startsWith(CLAUDE_LEFT_CONVERSATION)) return t(strings, 'main.error.claudeLeftConversation');
  if (raw.startsWith(`${DEEPSEEK_SEND_REFUSED}:`)) {
    const notice = / — (.+)$/.exec(raw)?.[1]?.trim() ?? '';
    return t(strings, notice ? 'main.error.deepseekRefused' : 'main.error.deepseekRefusedNoNotice', { notice });
  }
  const captureTime = CAPTURE_TIMEOUT_RE.exec(raw);
  if (captureTime) return t(strings, 'main.error.captureTimeout', { seconds: captureTime[1] });
  for (const [pattern, key] of PROVIDER_ERROR_PATTERNS) {
    const match = pattern.exec(raw);
    if (match) return t(strings, key, { provider: match[1] });
  }
  return null;
}

export function localizeUserFacingError(raw: string, strings: Record<string, string>): string {
  if (raw.startsWith(NOTHING_SENT)) return localizeUserFacingError(raw.slice(NOTHING_SENT.length), strings);
  const usageLimit = parseClaudeUsageLimit(raw);
  if (usageLimit) {
    return usageLimit.resetsAt === null
      ? t(strings, 'main.error.claudeUsageLimitNoTime', { notice: usageLimit.noticeText }).trim()
      : t(strings, 'main.error.claudeUsageLimit', { time: formatResetTime(usageLimit.resetsAt) });
  }

  const known = localizeKnownError(raw, strings);
  if (known) return known;

  const wrapped = AUTOMATION_FAILED_RE.exec(raw);
  if (wrapped) {
    const inner = wrapped[2].replace(/^(?:Uncaught )?Error: /, '').trim();
    return localizeKnownError(inner, strings)
      ?? t(strings, AUTOMATION_FAILED_KEYS[wrapped[1]], { error: inner });
  }

  const empty = BYOK_EMPTY_FIELD_RE.exec(raw);
  if (empty) return t(strings, BYOK_EMPTY_FIELD_KEYS[empty[1]], { name: empty[2] ?? 'BYOK' });

  const prefixHandlers: [string, string][] = [
    ['BYOK image unusable: ', 'main.error.byokImageUnusable'],
    ['BYOK refused: ', 'main.error.byokRefused'],
    ['BYOK request failed: ', 'main.error.byokRequestFailed'],
  ];
  for (const [prefix, key] of prefixHandlers) {
    if (raw.startsWith(prefix)) {
      return t(strings, key, { error: raw.slice(prefix.length) });
    }
  }
  return raw;
}

export function buildTaskInstruction(
  customInstruction: string | undefined,
  syncEnabled: boolean,
  locale: string,
  extraRules: string[] = [],
): string {
  const manualInstruction = (customInstruction ?? '').trim();
  const localeInstruction = buildLocaleSystemInstruction(syncEnabled, locale);
  const parts = [manualInstruction, localeInstruction, ...extraRules.map((rule) => rule.trim())].filter(Boolean);
  if (parts.length === 0) return '';
  return `System Instruction: ${parts.join('\n')}`;
}

export function buildCombinedPromptFromPrefs(
  prefs: PromptPreferences,
  strings: Record<string, string>,
): string {
  const parts: string[] = [];
  const nickname = (prefs.nickname ?? '').trim();
  if (nickname) {
    const nicknameTemplate = t(strings, 'settings.prompt.built.nickname');
    parts.push(nicknameTemplate.replace(/\{\{name\}\}/g, () => nickname));
  }
  if (prefs.tone !== 'default') {
    const toneText = t(strings, `settings.prompt.built.tone.${prefs.tone}`);
    if (toneText) parts.push(toneText);
  }
  if (prefs.length !== 'auto') {
    const lengthText = t(strings, `settings.prompt.built.length.${prefs.length}`);
    if (lengthText) parts.push(lengthText);
  }
  if ((prefs.customInstructions ?? '').trim()) {
    const extraLabel = t(strings, 'settings.prompt.built.extra');
    parts.push(`${extraLabel}${prefs.customInstructions.trim()}`);
  }
  return parts.filter(Boolean).join('\n');
}

export function buildLocaleSystemInstruction(syncEnabled: boolean, locale: string): string {
  if (!syncEnabled) return '';
  const localeCode = normalizeLocaleCode(locale);
  if (!localeCode) return '';
  const template = langCache['system.localeInstruction']
    ?? 'Please respond in {{locale}}.';
  return template.replace(/\{\{locale\}\}/g, localeCode);
}

export function stripSystemInstruction(rawPrompt: string): string {
  const normalized = (rawPrompt ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n');
  const systemInstructionBlock = /^System Instruction:[^\n]*(?:\n(?!\n)[^\n]*)*(?:\n|$)/gim;
  const stripped = normalized.replace(systemInstructionBlock, '');
  return stripped.replace(/\n{3,}/g, '\n\n').trim();
}

export function normalizeLocaleCode(rawLocale: string): string {
  const trimmed = (rawLocale ?? '').trim().replace('_', '-');
  if (!trimmed) return '';
  const parts = trimmed.split('-').filter(Boolean);
  if (parts.length === 0) return '';
  const [language, ...rest] = parts;
  const normalizedRest = rest.map((part) => {
    if (/^[a-z]{2}$/i.test(part)) return part.toUpperCase();
    if (/^[a-z]{4}$/i.test(part)) return part[0].toUpperCase() + part.slice(1).toLowerCase();
    return part;
  });
  return [language.toLowerCase(), ...normalizedRest].join('-');
}
