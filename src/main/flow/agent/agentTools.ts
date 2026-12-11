import * as os from 'node:os';
import { didYouMean } from '../../../shared/nearestName';
import * as path from 'node:path';
import { AGENT_HELP_TOOL } from '../../../shared/agentStepLabel';
import type { SkillType } from '../../../shared/types';
import { SKILL_SPECS, SKILLS_WITHOUT_OUTPUT_KEY } from '../../../shared/flowSkillSchema';
import type { SkillSpec } from '../../../shared/flowSkillSchema';
import { unwrapMarkdownLink, unwrapSelfLinks, unwrapSelfLinksDeep } from '../../../shared/markdownLinkUnwrap';
import { SYSINFO_DEFAULT_FIELDS, SYSINFO_LIVE_FIELDS } from '../../../shared/sysinfoFields';
import {
  AGENT_BUILTIN_TOOLS, buildBuiltinCatalog, builtinConfigKeys, builtinRequiredFields, builtinToolEntry, isBuiltinTool,
} from './agentBuiltins';
import { sendLog } from '../../helpers';
import type { AgentBuiltinTool } from './agentBuiltins';
import type { KnowledgeScopeEntry } from './agentKnowledge';
import { isLegalTool, LEGAL_TOOLS, legalToolMeant } from './agentLegal';
import { readDoing } from './agentDoing';
import { readPlanFields, readStepBudget } from './agentPrompts';
import { readIntent } from './actionGate';
import type { GoalIntent } from './actionGate';
import type { Validation } from './structuredLlm';
import { isImplicitFinish } from './proseFinish';

export const AGENT_ALLOWED_SKILLS: readonly SkillType[] = [
  'browser',
  'search',
  'research',
  'youtube',
  'youtube_download',
  'gmap_reviews',
  'llm',
  'file_read',
  'file_list',
  'file_write',
  'shell',
  'clipboard',
  'sysinfo',
  'weather',
  'air_quality',
  'stock',
  'forex',
  'almanac',
  'tw_invoice',
  'app_store',
  'random',
  'notify',
];

const ALLOWED_SET = new Set<SkillType>(AGENT_ALLOWED_SKILLS);

export function isAllowedTool(name: string): name is SkillType {
  return ALLOWED_SET.has(name as SkillType);
}

export interface AgentToolScope {
  skills: readonly SkillType[];
  builtins: boolean;
  flows?: boolean;
  delegate?: boolean;
  pictures?: boolean;
  hotelReviews?: boolean;
  documents?: boolean;
  agentSkills?: boolean;
  skillTools?: false;
  knowledge?: readonly KnowledgeScopeEntry[];
}

export function withKnowledgeCapability(scope: AgentToolScope, entries: readonly KnowledgeScopeEntry[]): AgentToolScope {
  const { knowledge: _knowledge, ...rest } = scope;
  return entries.length > 0 ? { ...rest, knowledge: entries } : rest;
}

export function knowledgeOnlyScope(entries: readonly KnowledgeScopeEntry[]): AgentToolScope {
  return { skills: [], builtins: false, knowledge: entries };
}

export function withDocumentCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled === (scope.documents === true)) return scope;
  const { documents: _documents, ...rest } = scope;
  return enabled ? { ...rest, documents: true } : rest;
}

export function withPictureCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled === (scope.pictures === true)) return scope;
  const { pictures: _pictures, ...rest } = scope;
  return enabled ? { ...rest, pictures: true } : rest;
}

export function withHotelReviewCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled === (scope.hotelReviews === true)) return scope;
  const { hotelReviews: _hotelReviews, ...rest } = scope;
  return enabled ? { ...rest, hotelReviews: true } : rest;
}

export function withMapsConnector(scope: AgentToolScope, held: boolean): AgentToolScope {
  return held ? { ...scope, skills: scope.skills.filter((skill) => skill !== 'gmap_reviews') } : scope;
}

export const SUBAGENT_EXCLUDED_SKILLS: ReadonlySet<SkillType> = new Set<SkillType>(['shell', 'file_write', 'youtube_download', 'notify', 'clipboard']);

export const CONFIRM_REQUIRED_TOOLS: ReadonlySet<string> = new Set<SkillType>(['shell']);

export function readOnlyScope(scope: AgentToolScope): AgentToolScope {
  return {
    skills: scope.skills.filter((skill) => !SUBAGENT_EXCLUDED_SKILLS.has(skill)),
    builtins: false,
    delegate: false,
    ...(scope.knowledge?.length ? { knowledge: scope.knowledge } : {}),
  };
}

export function skillTestScope(): AgentToolScope {
  return { skills: AGENT_ALLOWED_SKILLS.filter((skill) => !SUBAGENT_EXCLUDED_SKILLS.has(skill)), builtins: false, agentSkills: true };
}

export const FULL_TOOL_SCOPE: AgentToolScope = {
  skills: AGENT_ALLOWED_SKILLS,
  builtins: true,
};

export const BOT_TOOL_SCOPE: AgentToolScope = {
  skills: AGENT_ALLOWED_SKILLS.filter((skill) => skill !== 'shell' && skill !== 'file_write' && skill !== 'youtube_download'),
  builtins: true,
  flows: false,
};

export const WEB_SKILLS: readonly SkillType[] = ['search', 'research', 'browser'];

const WEB_SKILL_SET = new Set<SkillType>(WEB_SKILLS);

export function isWebTool(tool: string): boolean {
  return WEB_SKILL_SET.has(tool as SkillType) || tool === 'agoda_reviews' || tool === 'image_search' || tool === 'movie_info' || tool === 'price_search' || isLegalTool(tool);
}

export function withWebCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled) return scope;
  return withHotelReviewCapability({ ...scope, skills: scope.skills.filter((skill) => !WEB_SKILL_SET.has(skill)) }, false);
}

export const LOCAL_SKILLS: readonly SkillType[] = ['file_read', 'file_list', 'clipboard', 'sysinfo', 'notify'];

const LOCAL_SKILL_SET = new Set<SkillType>(LOCAL_SKILLS);

export function withLocalCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled) return scope;
  return { ...scope, skills: scope.skills.filter((skill) => !LOCAL_SKILL_SET.has(skill)) };
}

export function withFlowCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled === scopeHasFlowTools(scope) || !scope.builtins) return scope;
  return { ...scope, flows: enabled };
}

export function withShellCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  const has = scope.skills.includes('shell');
  if (enabled === has) return scope;
  return {
    ...scope,
    skills: enabled ? [...scope.skills, 'shell'] : scope.skills.filter((skill) => skill !== 'shell'),
  };
}

export const BOT_CHAT_TOOL_SCOPE: AgentToolScope = {
  skills: ['search', 'research', 'browser', 'youtube', 'gmap_reviews', 'weather', 'air_quality', 'stock', 'forex', 'almanac', 'tw_invoice', 'app_store', 'random'],
  builtins: false,
};

export function flowStepScope(botRun: boolean): AgentToolScope {
  return { skills: [...BOT_CHAT_TOOL_SCOPE.skills, ...(botRun ? [] : ['sysinfo' as const])], builtins: false, agentSkills: true };
}

export type AgentScopeFailure = 'not-connected' | 'no-room';

const SCOPE_FAILURE_TEXT: Record<AgentScopeFailure, string> = {
  'not-connected': 'MCP server is not connected',
  'no-room': 'MCP catalog does not fit',
};

export class AgentScopeError extends Error {
  constructor(readonly reason: AgentScopeFailure) {
    super(SCOPE_FAILURE_TEXT[reason]);
    this.name = 'AgentScopeError';
  }
}

export type AgentRunFailure = 'invalid_output' | 'step_limit' | 'stale_provider';

export class AgentRunError extends Error {
  constructor(readonly reason: AgentRunFailure, detail: string, readonly provider = '') {
    super(detail);
    this.name = 'AgentRunError';
  }
}

export { AGENT_HELP_TOOL };

export type AgentHelpTool = typeof AGENT_HELP_TOOL;

export function isHelpTool(name: string): name is AgentHelpTool {
  return name === AGENT_HELP_TOOL;
}

export const AGENT_BRIEF_ONLY_TOOLS: readonly SkillType[] = [
  'sysinfo', 'air_quality', 'almanac', 'tw_invoice', 'app_store', 'gmap_reviews', 'youtube', 'youtube_download', 'llm', 'forex', 'random', 'stock', 'weather',
  'file_read', 'file_list', 'file_write', 'shell', 'clipboard', 'notify', 'search',
];

const BRIEF_ONLY_SET = new Set<SkillType>(AGENT_BRIEF_ONLY_TOOLS);

// SECURITY: the workspace/sandbox wording must survive into these tier-1 briefs. A model
const AGENT_TOOL_BRIEFS: Partial<Record<SkillType, string>> = {
  search: 'Web search: a ranked JSON list of {title, link, snippet}, no page content. For a link to open or pass on; for an answer, research. "recent" day/week/month for news.',
  file_read: 'Read a text or PDF file anywhere on this PC (relative = workspace) except system, credential or dot folders; call file_list first, never guess a path.',
  file_list: "List a folder's files and subfolders with size and date, anywhere file_read reaches (relative path = workspace).",
  stock: 'Stock/index quotes, several comma-separated symbols: AAPL, Taiwan 2330.TW/.TWO, ^TWII. "period" (6mo, ytd) adds history; "date" a day\'s close.',
  forex: 'Exchange rate + converted amount; "period" (3mo) adds history, "date" a day\'s rate.',
  weather: 'Weather now and today\'s range; "date" (tomorrow, +N, A..B) = hourly rain, feels-like, wind; "hours" 13-18. Taiwan places in Chinese, others English.',
  sysinfo: "This computer's OS, CPU, RAM, GPU, local IP, deviceBatteries, battery, gpuTemp, gpuUsage, cpuUsage (no CPU temp). Only in fields: publicIp, disks, printers, more hardware/network.",
  file_write: 'Save text as a file in the workspace folder (Downloads/Yobi), "folder" blank; elsewhere is refused. "filename" needs its extension (.md, .srt).',
  youtube: "A video link's words as plain text (no time codes) + its title.",
  youtube_download: 'Save a video or social post link (X, Instagram, Bluesky…) to the workspace folder (Downloads/Yobi): "quality" "720"/"best", "mp3" sound, "srt" timed subtitles.',
  almanac: '農民曆 of ANY "date", month or year ("lunar"/"leap": lunar → Gregorian): 宜忌, clash, lucky hours. "time" HH:MM: 時辰 + 八字 (birth time → their 八字). Good days for an "activity" over "days" (a year, ONE call), no "zodiac" clash, "weekends":"true" Sat/Sun. Never guess.',
  tw_invoice: 'Taiwan receipt lottery (統一發票) winning numbers, or check "numbers" (8 digits or last 3) in code; "period" blank = every claimable one. Never match digits yourself.',
  app_store: 'App price + in-app purchases by name or link; store "googleplay" = Android. Show its link.',
  llm: 'Ask a language model a sub-question about text you put in the prompt (summarize, extract). Do NOT use it for reasoning you can do yourself: it costs a whole step.',
  shell: "Run ONE system command. The user approves each one; a refusal is final. Never as admin; credential stores and system folders are refused. For what no other tool reads: ports, processes, services.",
};

const AGENT_TOOL_HIDDEN_FIELDS: Partial<Record<SkillType, ReadonlySet<string>>> = {
  youtube_download: new Set(['destination', 'folder']),
  youtube: new Set(['fallbackProvider']),
  llm: new Set(['skill']),
};

const AGENT_HIDDEN_FIELDS = new Set<string>([
  'attachments',
  'emitFailFlag', 'includeImage', 'provider', 'saveToHistory', 'useMemory', 'useUserMemory', 'useTools',
  'exportFormat', 'exportWidth', 'exportTitle', 'exportFileName', 'exportShowProvider', 'exportShowTimestamp', 'palette',
]);

export const AGENT_FIELD_DEFAULTS: Partial<Record<SkillType, Record<string, string>>> = {
  research: { depth: 'quick' },
  sysinfo: { fields: [...SYSINFO_DEFAULT_FIELDS, ...SYSINFO_LIVE_FIELDS].join(',') },
};

const AGENT_TOOL_DOCS: Partial<Record<SkillType, { summary: string; output?: string; fields?: Record<string, string> }>> = {
  browser: {
    summary: 'Read web pages as visible text (renders JavaScript): a URL, or a JSON array or comma/newline list of them. NOT for running a web search: use search/research.',
    output: "the page's visible text (several pages joined by '---').",
    fields: { requireAll: '"true" fails unless every page reads; default keeps the readable ones' },
  },
  search: {
    summary: 'Search the web and return a ranked list of results — titles, links and snippets only, NO page content. Use this only when you want the raw links yourself (e.g. to pick one specific page for browser). If you want an ANSWER from the web, use research instead.',
    output: "a JSON array of {title, link, snippet} ranked by relevance ('[]' if nothing matched); snippet is the result-page summary and may be empty.",
  },
  research: {
    summary: 'Research a focused QUESTION and return a cited answer in ONE step. Prefer this for evidence. Repeat only for a distinct missing fact; after weak results change keywords or read a source with browser/urls, not a rephrase.',
    output: 'a written answer with [n] source numbers and a SOURCES line naming their pages.',
    fields: {
      urls: 'read exactly these pages instead of searching (links the user pasted or an earlier step found): a JSON array or comma/newline list',
      depth: '"quick" (default: 5 pages, fast) or "standard" (up to 12 pages, slow) — standard only once a quick one came back thin',
    },
  },
  youtube: {
    summary: "Fetch the transcript of a video link (YouTube, and other video sites such as bilibili or Vimeo when they can be read signed out).",
    output: 'the transcript as plain text with no time codes (empty if the video has no captions or the URL is invalid); also provides the title (YouTube only). For a subtitle file with timings use youtube_download "srt".',
  },
  youtube_download: {
    summary: 'Download one video link (YouTube and the other video sites) into the workspace folder (Downloads/Yobi), or save the photos and videos of one social post link (X, Instagram, Bluesky, PTT and other post sites; pass only the link). Downloads there are deleted after the time set in Settings.',
    output: "the saved files' paths, which the file tools and export_file take (the files also go out with your answer).",
    fields: { quality: '"720", "1080" or another height, "best", "mp3" (the sound alone) or "srt" (the subtitles with their time codes, no download tools needed); a missing quality fails and lists the available ones. A post link takes "best" (every photo and video) or "mp3"' },
  },
  gmap_reviews: {
    summary: "Fetch Google Maps reviews for one place, plus the place-level aggregate. Accepts share links and full place URLs. sort 'mixed' (default) samples newest/lowest/highest so both good and bad reviews appear.",
    output: "a JSON array of {author, rating, date, text, reply} newest-first ('[]' if none); also provides fields place (name), rating (overall stars), total (review count), distribution (star breakdown), positive (positive share %), verdict (overall label), tier (0-9).",
  },
  llm: {
    summary: 'Ask a language model a sub-question — e.g. summarize or extract from a large piece of text you include inline in the prompt — and receive its answer as the observation. Do NOT use it for reasoning you can do yourself: it spends a whole step to tell you something you already know.',
    output: "the model's answer text.",
  },
  file_read: {
    summary: "Read a local text or PDF file anywhere on this computer. Refused: system folders, credential and dot folders (~/.ssh), app data (AppData, ~/Library), key or password files, and network paths. A relative path is in the workspace folder (Downloads/Yobi); Documents/, Downloads/ and Desktop/ at the start name those folders. Use / as the separator (e.g. Documents/notes.txt, ~/Videos/Show/ep1.srt, D:/Media/notes.txt). If unsure of the name, call file_list first — a guessed path is refused, not corrected.",
    output: "the file's text (empty if the path is blank); each PDF page follows a '--- page N ---' line.",
  },
  file_list: {
    summary: "List the files in a local directory (non-recursive; subfolders included), anywhere file_read may read; the same locations are refused. Use / as the separator (e.g. Documents, or ~/Videos/Show).",
    output: 'a JSON array of {title, link, type ("folder" or "file"), size (bytes, files only), modified} with folders first; project: "git" marks a folder that is a code repository; a first {insideProject: path} means the listed folder is inside that repository; a last {omitted: N} means N more were not listed.',
  },
  clipboard: {
    summary: 'Read from or write to the system clipboard.',
    output: "the clipboard text when action='read'; empty when action='write'.",
  },
  sysinfo: {
    summary: "Collect local system / hardware / network info (OS, CPU, GPU, memory, system language, local IP, uptime, time) and its live state: cpuUsage, gpuUsage, gpuTemp, gpuMemoryUsed, battery, batteryCharging, deviceBatteries (Bluetooth), lowBatteryDevices. With fields, only the keys it lists. No CPU temperature: Windows gives it to administrator drivers only, so say that instead of trying a shell command. The public (external) IP is collected only when fields lists publicIp — use this, not a web search or a shell command.",
    output: "one string (key:value lines for format='text', or a JSON document for format='json'); each collected field is also provided as an individual sub-field (e.g. locale, cpu, publicIp). cpuCores counts logical processors (threads), not physical cores. A live value: 'none' = no such hardware, 'not available' = not reported, 'unknown' = the read failed. '(not connected, last known)' = the level from when that device was last in use, not now.",
  },
  weather: {
    summary: 'Get the weather for a place NAME (Open-Meteo, no API key). Without date/hours: current conditions plus today\'s high/low and rain chance. With "date" and/or "hours": per-day summaries and an hourly table in the place\'s local time — forecast up to 14 days ahead, model data up to 92 days back, at most 16 days per call. Keep a Taiwan place in Chinese as given (e.g. "高雄鳳山"); name other places in English.',
    output: 'without date/hours: a JSON object {location, temp, feelsLike, condition, humidity, windSpeed, unit, isDay, high, low, rainChance}; the same values are also provided as individual fields. rainChance is the DAILY MAX precipitation %, not the chance for a given part of the day. With date/hours: {location, source, timezone, from, to, hours, units, dayCols, days, step, hourCols, hourly, codes}: days rows follow dayCols (condition = the most significant weather in those hours; kind past/today/forecast); hourly maps each date to rows following hourCols, the code explained in codes; step = how often rows appear. Compare the hours the user asked about from the rows. Conditions are English — translate them.',
  },
  air_quality: {
    summary: 'Get the current air quality (AQI) for a place NAME (Open-Meteo, no API key); a location in Taiwan reads the nearest Ministry of Environment ground station instead when the user has saved a MOENV key. Keep a Taiwan place in Chinese as given (e.g. "高雄鳳山"); name other places in English.',
    output: 'a JSON object {location, station, aqi, level, status, statusLocal, pollutant, pm2_5, pm10, ozone, no2, so2, co, gasUnits, europeanAqi, source, observedAt}; level is 1-6 (1 Good … 6 Hazardous, 0 = no reading) and status is the English band name. Gas units differ by source — read gasUnits before quoting ozone/no2/so2/co. Most values are also provided as individual fields.',
  },
  stock: {
    summary: 'Get a stock / equity quote (Yahoo Finance, no API key). Market is set by the symbol suffix: US tickers as-is (AAPL), Taiwan .TW (2330.TW) or .TWO (OTC), indices with ^ (^TWII).',
    output: 'a JSON quote object; a single symbol also provides fields symbol, name, currency, price, open, high, low, volume, previousClose, change, changePct, marketTime, session. Several comma/newline symbols give a JSON array. marketTime is exchange-local time with its UTC offset; session "open" means price is intraday, NOT a close ("closed", or "" when unknown). With "period" or "date" each quote also has history {source, from, to, timezone, points, values, start, end, change, changePct, high, low, volume, at, series}: start/end/high/low are [date, close] of daily closes in the exchange\'s timezone, start being the close on or before from; at = the close on the requested date or the nearest trading day before it, with changeToEnd/changePctToEnd (a date outside the period leaves the period\'s figures alone); no trading day in the window (weekend, holiday, before the open) = points 0, a note, and start/end = the latest value before it; series = up to 30 [date, close] points incl. the high and low. With several symbols, a source/from/to/timezone/values equal to the first symbol\'s appears on the first only. Quote the computed change rather than your own arithmetic.',
  },
  forex: {
    summary: 'Get a near-live foreign-exchange rate, and an optional converted amount (Yahoo Finance, falling back to a once-daily rate table; no API key). With "period" or "date" it adds the rate history from Yahoo only: if Yahoo is unreachable the call fails rather than using the daily table.',
    output: 'a JSON object {base, target, rate, amount, converted, asOf, previousClose, changePct, session}; the values are also provided as individual fields. asOf carries its UTC offset. previousClose and changePct are empty when only the daily fallback source answered. With period/date also history (same shape as stock\'s, no volume; at.converted with an amount). History values are TARGET per 1 BASE (see quote): a falling USD/TWD means the TWD strengthened; state changePct with that direction.',
  },
  almanac: {
    summary: "The Chinese farmer's almanac (農民曆) for a date, computed locally: lunar date, stems and branches, zodiac, 黃道/黑道 and duty god, 宜/忌, lucky hours, clash and evil direction, 建除 officer, lunar mansion, god directions, Na Yin, spirits, Peng Zu taboos, fetus god, solar term, lunar festival. Use it for any lunar date or almanac question instead of recalling one; with a lunar date it gives the Gregorian day (中秋 = lunar \"YYYY-08-15\").",
    output: 'one day → a JSON object {date, weekday, lunar, lunarYear, zodiac, monthPillar, dayPillar, dayType, dutyGod, yi, ji, goodHours, clash, evilDirection, officer, mansion, joyGod, wealthGod, nayin, luckyGods, unluckyGods, pengzu, fetusGod, solarTerm, solarTermDay, festival}, plus hour {time, name, pillar, luck, dutyGod, yi, ji, eightChar} when "time" is set; several days → a JSON array of {date, weekday, lunar, dayType, dutyGod, yi, ji, clash, solarTerm, solarTermDay, festival}; with activity / zodiac / weekends → only the matching days as {date, weekday, lunar, dayType, clash, festival} ("[]" = none in that span), plus filters (what was already applied). clash is the sign the day is bad FOR (沖): a person of that sign avoids it; other signs are fine. Values are Chinese almanac terms; quote them as given. One call covers a year: put the whole span in "days", never split it.',
  },
  tw_invoice: {
    summary: "Taiwan's receipt lottery (統一發票) from the Ministry of Finance's official list: each period's 特別獎 (NT$10,000,000), 特獎 (NT$2,000,000) and 頭獎 (NT$200,000; its last 7 to 3 digits win 二獎 NT$40,000 down to 六獎 NT$200), the draw date and the claim window. With \"numbers\" it checks each receipt number for every prize in code — use it instead of comparing digits yourself. A receipt photo: read the 8 digits off it and pass them. Cloud-invoice exclusive prizes (雲端發票專屬獎) are not covered; the e-invoice platform notifies those.",
    output: 'no numbers → a JSON object {period, label, months, drawnAt, claimFrom, claimUntil, claimable, special, grand, first, extraSixth, link} (an array for "all"); with numbers → {checked, results: [{number, partial, matches: [{period, label, status, prize, name, amount, matched, atLeast, checkFullNumberFor, claimFrom, claimUntil, claimable}]}], notes}. matches [] = no prize in the checked periods. status "won" with atLeast = a last-3 match that wins at least that prize; "maybe" = only the full number can tell. A number matching two periods wins only if the receipt is from that period: say which. Also .text, ready lines in the user\'s language.',
  },
  random: {
    summary: 'Generate random WHOLE numbers within an inclusive range (both min and max can occur) — for dice, lottery numbers, picking an index, or jitter.',
    output: 'count 1 (or blank) → a single whole number as a string; count > 1 → a JSON array of whole numbers.',
  },
  notify: {
    summary: 'Show a desktop notification (system toast).',
  },
  shell: {
    summary: "Run ONE system command on the user's computer (Windows \"cmd\" or \"powershell\"; macOS/Linux the login shell) and return its combined output. The user is asked to approve every command before it runs and a refusal is FINAL — never rephrase a refused command and send it again. It runs with the workspace folder (Downloads/Yobi) as the working directory, so a relative path or a redirect lands there. It never runs as administrator, and a command that names a credential store (.ssh, .aws, .claude, a credentials file, the Credential Manager, a registry hive) or a system directory (Windows, Program Files, System32) is refused before the user is even asked. Use it for this computer's state that no other tool reads (listening ports, running processes, services, installed programs): pick the command yourself, then answer from its output — never hand the user a command to run instead. NOT for fetching web pages (use browser or research), and NOT for reading a file that file_read can read.",
    output: "the command's stdout, trimmed — or its stderr when stdout is empty. A non-zero exit comes back as an ERROR observation carrying the message.",
  },
  file_write: {
    summary: 'Write text to a local file and return its path, which the other file tools take. Only the workspace folder (Downloads/Yobi) is allowed — every other folder can be read but not written, and any other destination is refused, not corrected. Leave "folder" blank to write there; parent folders are created for you. Give "filename" the extension its content needs (.md, .csv, .json, .srt for subtitles; none = .txt). Use it to save something the user asked to keep — not to stash notes for yourself between steps.',
  },
};

function sanitizeFieldDesc(desc: string): string {
  return desc
    .replace(/;?\s*may embed \{\{variables\}\}/gi, '')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const RECENT_FIELD = { key: 'recent', desc: '"day"/"week"/"month": only that recent, for news' };

const AGENT_EXTRA_FIELDS: Partial<Record<SkillType, SkillSpec['fields']>> = {
  search: [RECENT_FIELD],
  research: [
    RECENT_FIELD,
    { key: 'answer', desc: '"false" if more steps follow it; "true" if it alone answers the GOAL (its answer goes to the user as is)' },
  ],
  shell: [
    { key: 'skill', desc: 'the installed skill whose scripts the command runs; puts its folder in the SKILL_DIR environment variable (default: the skill you loaded last)' },
  ],
};

export function visibleFieldsOf(spec: SkillSpec) {
  const hidden = AGENT_TOOL_HIDDEN_FIELDS[spec.type];
  return [...spec.fields.filter((f) => !AGENT_HIDDEN_FIELDS.has(f.key) && !hidden?.has(f.key)), ...(AGENT_EXTRA_FIELDS[spec.type] ?? [])];
}

export function describeShellHost(platform: string, release: string, loginShell: string | undefined): string {
  if (platform === 'win32') {
    const [major, , build] = release.split('.').map(Number);
    const name = major === 10 ? (build >= 22_000 ? 'Windows 11' : 'Windows 10') : 'Windows';
    return `Host: ${name}, cmd ("shell": "powershell" for PowerShell).`;
  }
  const shell = path.basename(loginShell || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash'));
  return `Host: ${platform === 'darwin' ? 'macOS' : 'Linux'}, ${shell}.`;
}

function shellHostNote(): string {
  return describeShellHost(process.platform, os.release(), process.env.SHELL);
}

function withHostNote(type: SkillType, text: string): string {
  return type === 'shell' ? `${text} ${shellHostNote()}` : text;
}

function renderAgentToolLine(spec: SkillSpec): string {
  const doc = AGENT_TOOL_DOCS[spec.type];
  const summary = withHostNote(spec.type, doc?.summary ?? spec.summary);
  const visibleFields = visibleFieldsOf(spec);
  const fields = visibleFields.length === 0
    ? 'no config.'
    : `config keys: ${visibleFields
        .map((f) => `"${f.key}" (${sanitizeFieldDesc(doc?.fields?.[f.key] ?? f.desc)}${f.required ? '; REQUIRED' : ''})`)
        .join('; ')}`;
  const hasOutput = !SKILLS_WITHOUT_OUTPUT_KEY.includes(spec.type);
  const returns = hasOutput && doc?.output ? ` → returns: ${doc.output}` : '';
  return `- "${spec.type}": ${summary} ${fields}${returns}`;
}

export const OPTS_MARKER = '[+opts]';

function renderBriefToolLine(spec: SkillSpec): string {
  const brief = withHostNote(spec.type, AGENT_TOOL_BRIEFS[spec.type] ?? spec.brief);
  const visibleFields = visibleFieldsOf(spec);
  const required = visibleFields.filter((f) => f.required).map((f) => `"${f.key}"`);
  const config = required.length > 0 ? `config: ${required.join(', ')} (REQUIRED).` : 'config: none required.';
  const opts = visibleFields.some((f) => !f.required) ? ` ${OPTS_MARKER}` : '';
  return `- "${spec.type}": ${brief} ${config}${opts}`;
}

function helpToolLine(): string {
  return [
    `- "${AGENT_HELP_TOOL}": Another tool's FULL entry (optional config keys, exact output), before calling it.`,
    'config keys: "tool" (its name; REQUIRED) → returns: that entry.',
  ].join(' ');
}

function optsFooter(): string {
  return `A line marked ${OPTS_MARKER} shows only its REQUIRED config; call "${AGENT_HELP_TOOL}" first for its optional settings or exact output shape.`;
}

function specsForAgent(scope: AgentToolScope = FULL_TOOL_SCOPE): SkillSpec[] {
  const allowed = new Set<SkillType>(scope.skills);
  return SKILL_SPECS.filter((spec) => allowed.has(spec.type));
}

export function scopeHasImageSearch(scope: AgentToolScope): boolean {
  return scope.pictures === true && scope.skills.includes('search');
}

export function scopeHasFlowTools(scope: AgentToolScope): boolean {
  return scope.builtins && scope.flows !== false;
}

function builtinNames(scope: AgentToolScope): AgentBuiltinTool[] {
  const flows = scopeHasFlowTools(scope);
  return AGENT_BUILTIN_TOOLS.filter((tool) => {
    if (scope.skillTools === false && SKILL_NAMED_TOOLS.includes(tool)) return false;
    if (tool === 'draw_image') return scope.pictures === true;
    if (tool === 'image_search') return scopeHasImageSearch(scope);
    if (tool === 'agoda_reviews') return scope.hotelReviews === true;
    if (tool === 'export_file') return scope.documents === true;
    if (tool === 'kb_search') return (scope.knowledge?.length ?? 0) > 0;
    if (tool === 'use_skill') return scope.agentSkills === true;
    if (tool === 'movie_info') return scope.agentSkills === true && scope.skills.includes('browser');
    if (tool === 'price_search') return scope.agentSkills === true;
    if (tool === 'ai_usage') return scope.agentSkills === true && scope.skills.includes('shell') && scope.skills.includes('sysinfo');
    if (isLegalTool(tool)) return scope.agentSkills === true && scope.skills.includes('browser');
    if (!scope.builtins) return false;
    return tool === 'delegate' ? scope.delegate === true : flows;
  });
}

const SKILL_NAMED_TOOLS: readonly AgentBuiltinTool[] = ['movie_info', 'price_search', 'ai_usage', ...LEGAL_TOOLS];

export function skillNamedTools(scope: AgentToolScope): Record<string, string> {
  const callable = builtinNames(scope);
  return Object.fromEntries(SKILL_NAMED_TOOLS.filter((tool) => callable.includes(tool)).map((tool) => [tool, builtinToolEntry(tool)]));
}

function builtinCatalogFor(scope: AgentToolScope): string {
  return buildBuiltinCatalog(
    scope.builtins && scope.delegate === true,
    scopeHasFlowTools(scope),
    scope.pictures === true,
    scope.hotelReviews === true,
    scope.documents === true,
    scope.agentSkills === true,
    scope.knowledge ?? [],
    scopeHasImageSearch(scope),
  );
}

function toolNames(scope: AgentToolScope): string[] {
  return [
    ...scope.skills,
    ...builtinNames(scope),
    AGENT_HELP_TOOL,
  ];
}

export function buildToolCatalog(scope: AgentToolScope = FULL_TOOL_SCOPE, allBrief = false): string {
  const blocks: string[] = [];
  if (scope.skills.length > 0) {
    blocks.push(specsForAgent(scope)
      .map((spec) => (allBrief || BRIEF_ONLY_SET.has(spec.type)
        ? renderBriefToolLine(spec)
        : renderAgentToolLine(spec)))
      .join('\n'));
  }
  const builtinCatalog = builtinCatalogFor(scope);
  if (builtinCatalog) blocks.push(builtinCatalog);
  blocks.push(helpToolLine(), optsFooter());
  return blocks.join('\n');
}

export function describeToolSpec(name: string, scope: AgentToolScope = FULL_TOOL_SCOPE): string {
  const wanted = name.trim();
  if (!wanted) return 'ERROR: "tool" is required — name the tool you want the full entry for.';
  if (isHelpTool(wanted)) return helpToolLine();
  if (builtinNames(scope).includes(wanted as AgentBuiltinTool)) {
    const line = builtinToolEntry(wanted as AgentBuiltinTool);
    if (line) return line;
  }
  const spec = specsForAgent(scope).find((entry) => entry.type === wanted);
  if (!spec) {
    return `ERROR: "${wanted}" is not one of your tools. Pick one from TOOLS: ${toolNames(scope).join(', ')}.`;
  }
  return renderAgentToolLine(spec);
}

export function stepNumberIn(text: string): number {
  const numbers = text.match(/\d+/g) ?? [];
  return numbers.length === 1 ? Number(numbers[0]) : Number.NaN;
}

function allowedConfigKeys(type: string): Set<string> {
  if (isHelpTool(type)) return new Set(['tool']);
  if (isBuiltinTool(type)) return new Set(builtinConfigKeys(type));
  const spec = SKILL_SPECS.find((entry) => entry.type === type);
  return new Set(spec ? visibleFieldsOf(spec).map((field) => field.key) : []);
}

function requiredFieldsFor(type: SkillType | AgentBuiltinTool | AgentHelpTool): string[] {
  if (isHelpTool(type)) return ['tool'];
  if (isBuiltinTool(type)) return builtinRequiredFields(type);
  const spec = SKILL_SPECS.find((s) => s.type === type);
  return spec ? spec.fields.filter((f) => f.required).map((f) => f.key) : [];
}

export interface AgentAction {
  thought: string;
  action: 'call_tool' | 'finish' | 'ask_user' | 'deliver';
  tool?: SkillType | AgentBuiltinTool | AgentHelpTool;
  config?: Record<string, string>;
  title?: string;
  content?: string;
  question?: string;
  from?: number;
  plan?: string[];
  planDone?: number[];
  stepsNeeded?: number;
  intent?: GoalIntent;
  doing?: string;
  choices?: string[];
  done?: boolean;
  missing?: string;
  implicit?: boolean;
  memory?: string;
}

const MEMORY_FIELD_MAX = 1_200;
const MEMORY_FIELD_LINE = /^memory\\?_(?:add|update|forget)\s*[:：]/i;

export function readMemoryLines(obj: Record<string, unknown>): { memory?: string } {
  const raw = Array.isArray(obj.memory)
    ? obj.memory.filter((line): line is string => typeof line === 'string').join('\n')
    : typeof obj.memory === 'string' ? obj.memory : '';
  const lines = raw.slice(0, MEMORY_FIELD_MAX).split(/\r?\n/).map((line) => line.trim()).filter((line) => MEMORY_FIELD_LINE.test(line));
  return lines.length > 0 ? { memory: lines.join('\n') } : {};
}

export function withMemoryLines(content: string, obj: Record<string, unknown>): string {
  const held = new Set(content.split(/\r?\n/).map((line) => line.trim()));
  const fresh = (readMemoryLines(obj).memory ?? '').split('\n').filter((line) => line && !held.has(line));
  return fresh.length > 0 ? `${content}\n\n${fresh.join('\n')}` : content;
}

const MAX_CHOICES = 4;
const MAX_CHOICE_CHARS = 120;

export function readChoices(obj: Record<string, unknown>): { choices?: string[] } {
  if (!Array.isArray(obj.choices)) return {};
  const choices = [...new Set(obj.choices
    .filter((choice): choice is string => typeof choice === 'string')
    .map((choice) => choice.replace(/\s+/g, ' ').trim().slice(0, MAX_CHOICE_CHARS))
    .filter(Boolean))].slice(0, MAX_CHOICES);
  return choices.length > 0 ? { choices } : {};
}

export interface FinalAnswer {
  title: string;
  content: string;
  done?: boolean;
  missing?: string;
}

const MAX_MISSING_CHARS = 160;

export function readCompletion(obj: Record<string, unknown>): { done?: boolean; missing?: string } {
  const raw = obj.done;
  const done = typeof raw === 'boolean' ? raw
    : typeof raw === 'string' && /^(true|false)$/i.test(raw.trim()) ? raw.trim().toLowerCase() === 'true'
      : undefined;
  if (done === undefined) return {};
  if (done) return { done };
  const missing = typeof obj.missing === 'string'
    ? obj.missing.replace(/\s+/g, ' ').trim().slice(0, MAX_MISSING_CHARS)
    : '';
  return { done, ...(missing ? { missing } : {}) };
}

export function looksLikeRawData(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return false;
  try {
    const parsed = JSON.parse(trimmed);
    return typeof parsed === 'object' && parsed !== null;
  } catch {
    return false;
  }
}

export function validateFinalAnswer(json: unknown): Validation<FinalAnswer> {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, error: 'The response must be a single JSON object {"title": string, "content": string}.' };
  }
  const obj = json as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const content = typeof obj.content === 'string' ? obj.content.trim() : '';
  if (!title && !isImplicitFinish(obj)) return { ok: false, error: 'The answer needs a non-empty "title" string.' };
  if (!content) return { ok: false, error: 'The answer needs a non-empty "content" string.' };
  if (looksLikeRawData(content)) {
    return {
      ok: false,
      error: '"content" must be a written answer in prose synthesized from the observations — not raw JSON, a data array, or a list of links.',
    };
  }
  return { ok: true, value: { title, content, ...readCompletion(obj) } };
}

export { unwrapMarkdownLink };

const URL_VALUED_KEYS = new Set(['url', 'link']);

const URL_LIST_KEYS = new Set(['urls']);

function coerceConfigValue(value: unknown, key: string): string {
  if (URL_LIST_KEYS.has(key)) {
    if (typeof value === 'string') return unwrapSelfLinks(value);
    if (Array.isArray(value)) return JSON.stringify(unwrapSelfLinksDeep(value));
  }
  if (typeof value === 'string') return URL_VALUED_KEYS.has(key) ? unwrapMarkdownLink(value) : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  return JSON.stringify(value);
}

const MIN_QUESTION_CHARS = 4;

export type AskGate = boolean | 'no_request';

const ASK_REFUSED_NO_BUDGET = 'You cannot ask the user anything now — there is no budget left to act on a reply. Output a "finish" action with your best answer from the observations.';
const ASK_REFUSED_NO_REQUEST = 'You cannot ask the user anything about this GOAL — it holds no request of its own (a greeting, a lone number or word). If it answers something in the conversation above, do what that answer asks; otherwise output a brief "finish" action with "done": true.';

export function validateAgentAction(
  json: unknown,
  allowAsk: AskGate = false,
  scope: AgentToolScope = FULL_TOOL_SCOPE,
  deliverable: readonly number[] = [],
  batch = false,
): Validation<AgentAction> {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, error: 'The response must be a single JSON object.' };
  }
  const obj = json as Record<string, unknown>;
  const thought = typeof obj.thought === 'string' ? obj.thought : '';
  const action = obj.action;

  if (action === 'ask_user' && allowAsk !== true) {
    return { ok: false, error: allowAsk === 'no_request' ? ASK_REFUSED_NO_REQUEST : ASK_REFUSED_NO_BUDGET };
  }

  if (action === 'deliver') {
    if (deliverable.length === 0) {
      return {
        ok: false,
        error: 'There is no step whose observation is a finished answer, so "deliver" is not available. Output a "finish" action and write the answer yourself.',
      };
    }
    const from = typeof obj.from === 'number' ? obj.from : stepNumberIn(String(obj.from ?? ''));
    if (!deliverable.includes(from)) {
      return {
        ok: false,
        error: `"from" must be one of these step numbers: ${deliverable.join(', ')}. Got "${String(obj.from ?? '')}".`,
      };
    }
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (!title) return { ok: false, error: 'A "deliver" action needs a non-empty "title" string.' };
    return { ok: true, value: { thought, action: 'deliver', title, from, ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj) } };
  }

  if (action !== 'call_tool' && action !== 'finish' && action !== 'ask_user') {
    const shapes = [
      '"call_tool"',
      ...(batch ? ['"call_tools"'] : []),
      ...(allowAsk === true ? ['"ask_user"'] : []),
      ...(deliverable.length > 0 ? ['"deliver"'] : []),
      '"finish"',
    ];
    const listed = `${shapes.slice(0, -1).join(', ')} or ${shapes[shapes.length - 1]}`;
    return { ok: false, error: `The "action" field must be exactly ${listed}.` };
  }

  if (action === 'ask_user') {
    const question = typeof obj.question === 'string' ? obj.question.trim() : '';
    if (question.length < MIN_QUESTION_CHARS) {
      return { ok: false, error: 'An "ask_user" action needs a "question" string containing one specific question for the user.' };
    }
    return {
      ok: true,
      value: { thought, action: 'ask_user', question, ...readChoices(obj), ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj) },
    };
  }

  if (action === 'finish') {
    const answer = validateFinalAnswer(obj);
    if (!answer.ok) return { ok: false, error: answer.error };
    return {
      ok: true,
      value: {
        thought, action: 'finish', title: answer.value.title, content: withMemoryLines(answer.value.content, obj),
        ...readCompletion(obj), ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj),
        ...(isImplicitFinish(obj) ? { implicit: true } : {}),
      },
    };
  }

  const tool = legalToolMeant(typeof obj.tool === 'string' ? obj.tool : '');
  const names = toolNames(scope);
  const rejectTool: Validation<AgentAction> = {
    ok: false,
    error: `"tool" must be one of: ${names.join(', ')}. Got "${tool}".${didYouMean(tool, names)}`,
  };
  if (!isAllowedTool(tool) && !isBuiltinTool(tool) && !isHelpTool(tool)) return rejectTool;
  if (WEB_SKILL_SET.has(tool as SkillType) && !names.includes(tool)) {
    return {
      ok: false,
      error: `Web search is off in this chat, so "${tool}" cannot run. Answer from what you know in "finish", say it was not checked online, and that turning Web on lets you check it.`,
    };
  }
  if (!names.includes(tool)) return rejectTool;

  const rawConfig = obj.config;
  if (rawConfig !== undefined && (typeof rawConfig !== 'object' || rawConfig === null || Array.isArray(rawConfig))) {
    return { ok: false, error: 'The "config" field must be a JSON object of string values.' };
  }
  const allowed = allowedConfigKeys(tool);
  if (tool === 'ai_usage' && Object.keys(rawConfig ?? {}).length > 0) {
    return { ok: false, error: 'Tool "ai_usage" accepts no config fields.' };
  }
  const config: Record<string, string> = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries((rawConfig as Record<string, unknown>) ?? {})) {
    if (!allowed.has(key)) {
      dropped.push(key);
      continue;
    }
    config[key] = coerceConfigValue(value, key);
  }

  const missing = requiredFieldsFor(tool).filter((key) => !(config[key] ?? '').trim());
  if (missing.length > 0) {
    const ignored = dropped.length > 0
      ? ` Not fields of "${tool}" (ignored): ${dropped.join(', ')}. Its fields: ${[...allowed].join(', ')}.`
      : '';
    return {
      ok: false,
      error: `Tool "${tool}" is missing required config field(s): ${missing.join(', ')}.${ignored}`,
    };
  }
  if (dropped.length > 0) sendLog(`🧹 [Agent] ${tool}: ignored config key(s) it does not have: ${dropped.join(', ')}`);

  return {
    ok: true,
    value: { thought, action: 'call_tool', tool, config, ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj), ...readDoing(obj, tool), ...readMemoryLines(obj) },
  };
}
