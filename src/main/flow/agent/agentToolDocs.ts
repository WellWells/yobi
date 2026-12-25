import type { SkillType } from '../../../shared/types';
import type { SkillSpec } from '../../../shared/flowSkillSchema';
import { SYSINFO_DEFAULT_FIELDS, SYSINFO_LIVE_FIELDS } from '../../../shared/sysinfoFields';

export const AGENT_BRIEF_ONLY_TOOLS: readonly SkillType[] = [
  'sysinfo', 'air_quality', 'almanac', 'tw_invoice', 'app_store', 'gmap_reviews', 'youtube', 'youtube_download', 'llm', 'forex', 'random', 'stock', 'weather',
  'file_read', 'file_list', 'file_write', 'shell', 'clipboard', 'notify', 'search',
];

// SECURITY: the workspace/sandbox wording must survive into these tier-1 briefs.
export const AGENT_TOOL_BRIEFS: Partial<Record<SkillType, string>> = {
  search: 'Web search: ranked {title, link, snippet} JSON, no page content. For links to open or pass on; for an answer, research. "recent" day/week/month for news.',
  file_read: 'Read text/PDF or a recording\'s words ("listen": "1") in permitted folders (relative = workspace) except system/credential/dot folders; call file_list first, never guess a path.',
  file_list: "A folder's files and subfolders (size, date), anywhere file_read reaches (relative = workspace).",
  stock: 'Stock/index quotes, several comma-separated symbols: AAPL, Taiwan 2330.TW/.TWO, ^TWII. "period" (6mo, ytd) adds history; "date" a day\'s close.',
  forex: 'FX rate + converted amount ("amount": 5000); "period" (3mo) = history, "date" a day\'s rate.',
  weather: 'Weather now; any other day or a week needs "date" (tomorrow, +N, A..B) = hourly rain, feels-like, wind; "hours" 13-18. Taiwan places in Chinese, others English.',
  sysinfo: "This computer's OS, CPU, RAM, GPU, local IP, deviceBatteries, battery, gpuTemp, gpuUsage, cpuUsage (no CPU temp). Only in fields: publicIp, disks, printers, more hardware/network.",
  file_write: 'Save text as a file in the workspace folder (Downloads/Yobi), "folder" blank; elsewhere is refused. "filename" needs its extension (.md, .srt).',
  youtube: "A video link's words as plain text (no time codes) + its title.",
  youtube_download: 'Save a video/social post link (X, Instagram, Bluesky…) to the workspace folder (Downloads/Yobi). "quality": 720, best, mp3 or srt (timed subtitles), one per call.',
  almanac: '農民曆 of ANY "date", month or year ("lunar"/"leap": lunar → Gregorian): 宜忌, clash, lucky hours. "time" HH:MM: 時辰 + 八字 (birth time → their 八字). Good days for an "activity" in "days" ("2027-01-01 to 2027-03-31", a year: ONE call), no "zodiac" clash, "weekends":"true" Sat/Sun. Never guess.',
  tw_invoice: 'Taiwan receipt lottery (統一發票) winning numbers, or check "numbers" (8 digits or last 3) in code; "period" blank = every claimable one. Never match digits yourself.',
  app_store: 'App price + in-app purchases by name or link; "store" googleplay = Android. Show its link.',
  llm: 'Ask a language model about text you put in the prompt (summarize, extract). Do NOT use it for reasoning you can do yourself: it costs a step.',
  shell: "Run ONE system command. The user approves each one; a refusal is final. Never as admin; credential stores and system folders are refused. For what no other tool reads: ports, processes, services.",
};

const AGENT_TOOL_HIDDEN_FIELDS: Partial<Record<SkillType, ReadonlySet<string>>> = {
  youtube_download: new Set(['destination', 'folder']),
  youtube: new Set(['fallbackProvider']),
  llm: new Set(['skill', 'imageCompression']),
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

export const AGENT_TOOL_DOCS: Partial<Record<SkillType, { summary: string; output?: string; fields?: Record<string, string> }>> = {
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
    summary: "Read a local text or PDF file, or what is said in a recording, within the permitted folders. Refused: system folders, credential and dot folders (~/.ssh), app data (AppData, ~/Library), key or password files, and network paths. A relative path is in the workspace folder (Downloads/Yobi); Documents/, Downloads/ and Desktop/ at the start name those folders. Use / as the separator (e.g. Documents/notes.txt, ~/Videos/Show/ep1.srt, D:/Media/notes.txt). If unsure of the name, call file_list first — a guessed path is refused, not corrected.",
    output: "the file's text (empty if the path is blank); each PDF page follows a '--- page N ---' line; a recording's words, a new line for each speaker's turn.",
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
    summary: 'Get the weather for a place NAME (no API key): Open-Meteo, and for Taiwan the coming week as forecast by its Central Weather Administration. Without date/hours: current conditions plus today\'s high/low and rain chance. With "date" and/or "hours": per-day summaries and an hourly table in the place\'s local time — forecast up to 14 days ahead, model data up to 92 days back, at most 16 days per call. Keep a Taiwan place in Chinese as given (e.g. "高雄鳳山"); name other places in English.',
    output: 'without date/hours: a JSON object {location, temp, feelsLike, condition, humidity, windSpeed, unit, isDay, high, low, rainChance}; the same values are also provided as individual fields. rainChance is the DAILY MAX precipitation %, not the chance for a given part of the day. With date/hours: {location, source, timezone, from, to, hours, units, dayCols, days, step, hourCols, hourly, codes}: days rows follow dayCols (condition = the most significant weather in those hours; kind past/today/forecast); hourly maps each date to rows following hourCols, the code explained in codes; step = how often rows appear. Taiwan rows leave out amounts of rain (see notes). Compare the hours the user asked about from the rows. Conditions are English — translate them.',
  },
  air_quality: {
    summary: 'Get the current air quality (AQI) for a place NAME (Open-Meteo, no API key); a location in Taiwan reads the nearest Ministry of Environment ground station instead when the user has saved a MOENV key. Keep a Taiwan place in Chinese as given (e.g. "高雄鳳山"); name other places in English.',
    output: 'a JSON object {location, station, aqi, level, status, statusLocal, pollutant, pm2_5, pm10, ozone, no2, so2, co, gasUnits, europeanAqi, source, observedAt}; level is 1-6 (1 Good … 6 Hazardous, 0 = no reading) and status is the English band name. Gas units differ by source — read gasUnits before quoting ozone/no2/so2/co. Most values are also provided as individual fields.',
  },
  stock: {
    summary: 'Get a stock / equity quote (Yahoo Finance, no API key). Market is set by the symbol suffix: US tickers as-is (AAPL), Taiwan .TW (2330.TW) or .TWO (OTC), indices with ^ (^TWII).',
    output: 'a JSON quote object; a single symbol also provides fields symbol, name, currency, price, open, high, low, volume, previousClose, change, changePct, marketTime, session. Several comma/newline symbols give a JSON array. volume = shares; a Taiwan security adds volumeLots (張). marketTime is exchange-local time with its UTC offset; session "open" means price is intraday, NOT a close ("closed", or "" when unknown). With "period" or "date" each quote also has history {source, from, to, timezone, points, values, start, end, change, changePct, high, low, volume, at, series}: start/end/high/low are [date, close] of daily closes in the exchange\'s timezone, start being the close on or before from; at = the close on the requested date or the nearest trading day before it, with changeToEnd/changePctToEnd (a date outside the period leaves the period\'s figures alone); no trading day in the window (weekend, holiday, before the open) = points 0, a note, and start/end = the latest value before it; series = up to 30 [date, close] points incl. the high and low. A Taiwan security adds volume.dailyAvgLots (張) and technical, as of end: ma5/ma20 (月線)/ma60 (季線) and their direction, closeVsMa…Pct (negative = below it), lastDayVolumeVs20dAvg (that one day; 1 = usual), KD(9,3,3) k and d with the last cross (several symbols: only the distances to ma20 and ma60). One alone also gives what happened over the period: market (加權指數, same days; share = how the stock did against it), exDividends (filledOn = 填息) with changePctWithDividends, tradedHigh/tradedLow (intraday, where high/low are closes), notableDays (unusual volume, the steepest fall and rise). With several symbols, a source/from/to/timezone/values equal to the first symbol\'s appears on the first only. Quote the computed change rather than your own arithmetic.',
  },
  forex: {
    summary: 'Get a near-live foreign-exchange rate, and the converted amount: pass the amount asked about as "amount" instead of multiplying the rounded rate yourself (Yahoo Finance, falling back to a once-daily rate table; no API key). With "period" or "date" it adds the rate history from Yahoo only: if Yahoo is unreachable the call fails rather than using the daily table.',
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
    summary: 'Write text to a local file and return its path, which the other file tools take. Only the workspace folder (Downloads/Yobi) is allowed — other destinations are refused, not corrected. Leave "folder" blank to write there; parent folders are created for you. Give "filename" the extension its content needs (.md, .csv, .json, .srt for subtitles; none = .txt). Use it to save something the user asked to keep — not to stash notes for yourself between steps.',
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
  file_read: [
    { key: 'listen', desc: '"1" for a recording (mp3, m4a, wav, ogg…) whose words are needed: Google\'s Gemini hears the file and writes them down, names and numbers may be misheard. Set it at once when the user asks what is said in one; without it nothing is sent' },
  ],
  shell: [
    { key: 'skill', desc: 'the installed skill whose scripts the command runs; puts its folder in the SKILL_DIR environment variable (default: the skill you loaded last)' },
  ],
};

export function agentFieldsOf(spec: SkillSpec): { key: string; desc: string; required: boolean }[] {
  const doc = AGENT_TOOL_DOCS[spec.type];
  return visibleFieldsOf(spec).map((f) => ({ key: f.key, desc: sanitizeFieldDesc(doc?.fields?.[f.key] ?? f.desc), required: f.required === true }));
}

export function visibleFieldsOf(spec: SkillSpec) {
  const hidden = AGENT_TOOL_HIDDEN_FIELDS[spec.type];
  return [...spec.fields.filter((f) => !AGENT_HIDDEN_FIELDS.has(f.key) && !hidden?.has(f.key)), ...(AGENT_EXTRA_FIELDS[spec.type] ?? [])];
}
