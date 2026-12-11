import type { SkillType } from './types';

export type { SkillType };
import { PROVIDER_URLS, UPLOAD_CAPABLE_PROVIDER_LABELS } from './types';
import { DEFAULT_CAPTURE_PALETTE } from './capturePalettes';
import { LINK_SITE_ROWS } from './linkSites/rows';
import { IF_OPERATORS } from './ifCondition';
import { DEFAULT_LOW_BATTERY_PERCENT, SYSINFO_DEFAULT_FIELDS } from './sysinfoFields';

const VIDEO_SITE_LABELS = LINK_SITE_ROWS.filter((row) => row.shape === 'video').map((row) => row.label);
const VIDEO_SITE_NAMES = VIDEO_SITE_LABELS.length > 1
  ? `${VIDEO_SITE_LABELS.slice(0, -1).join(', ')} or ${VIDEO_SITE_LABELS.at(-1)}`
  : VIDEO_SITE_LABELS.join('');

const POST_PLATFORM_VALUES = LINK_SITE_ROWS.filter((row) => row.shape === 'post').map((row) => `"${row.label}"`).join(',');

export const DEFAULT_SKILL_CONFIG: Record<SkillType, Record<string, string>> = {
  shell: { command: '', shell: '' },
  run: { path: '', args: '' },
  js: { code: '' },
  browser: { url: '', includeImage: 'false', requireAll: 'false', emitFailFlag: 'false' },
  browser_open: { url: '', show: 'false' },
  browser_js: { page: '', code: '', emitFailFlag: 'false' },
  browser_close: { page: '' },
  llm: {
    prompt: '',
    useTools: 'false',
    skill: '',
    provider: '',
    attachments: '',
    saveToHistory: 'false',
    emitFailFlag: 'false',
    exportFormat: '',
    exportWidth: '',
    exportTitle: '',
    exportFileName: '',
    exportShowProvider: 'true',
    exportShowTimestamp: 'true',
    palette: '',
    useMemory: 'false',
    useUserMemory: 'false',
  },
  clipboard: { action: 'read', text: '' },
  delay: { delayMs: '1000' },
  notify: { title: '', body: '' },
  capture: { format: 'png', output: '' },
  share: {
    content: '', format: 'pdf', zip: 'false', width: '1200',
    title: '', filename: '', palette: 'linen', backgroundStyle: 'gradient',
    expire: '1week', burnAfterReading: 'false', emitFailFlag: 'false',
  },
  bot: { platform: 'auto', account: '', chatIds: '', message: '', attachment: '', attachmentType: 'auto', preview: '', buttons: '', emitFailFlag: 'false' },
  rss: { url: '', skip: '', skipProvider: '' },
  stop: { value: '' },
  comment: { note: '' },
  scraper: { url: '', itemSelector: '', titleSelector: '', linkSelector: '', maxItems: '5' },
  search: { query: '', limit: '10' },
  research: { query: '', urls: '', depth: 'standard', sources: '', emitFailFlag: 'false' },
  gmap_reviews: { url: '', sort: 'mixed', count: '100' },
  line_read: { account: '', chat: '', limit: '200', query: '', range: 'all', since: '', until: '', sinceLastRun: 'false' },
  line_send: { account: '', to: '', message: '', attachment: '', emitFailFlag: 'false' },
  telegram_read: { chat: '', range: 'last24h' },
  mcp: { server: '', tool: '', arguments: '', access: '', emitFailFlag: 'false' },
  loop: { input: '', loopVar: 'item', limitIterations: 'true', maxIterations: '5' },
  end_loop: {},
  if: { left: '', operator: 'is_true', right: '' },
  end_if: {},
  on_change: { value: '', withDiff: 'false' },
  break: {},
  continue: {},
  sysinfo: { format: 'text', fields: SYSINFO_DEFAULT_FIELDS.join(','), lowBatteryPercent: String(DEFAULT_LOW_BATTERY_PERCENT) },
  http: { method: 'GET', url: '', headers: '', body: '' },
  youtube: { url: '', fallbackProvider: '' },
  youtube_subs: { channels: '', perChannel: '3', skipShorts: 'true' },
  youtube_info: { input: '', destination: 'auto', emitFailFlag: 'false' },
  youtube_download: { url: '', quality: '', destination: 'auto', folder: '', emitFailFlag: 'false' },
  sticker_store: { input: '', folder: '' },
  x_posts: { accounts: '', perAccount: '5' },
  x_thread: { url: '', maxReplies: '20', emitFailFlag: 'false' },
  x_trends: { maxItems: '20', postsPerTrend: '5' },
  x_media: { input: '', destination: 'auto', folder: '', reader: '', emitFailFlag: 'false' },
  ptt_board: { board: '', keyword: '', scoreMode: 'none', score: '' },
  power: { action: '' },
  restart_app: {},
  file_write: { folder: '', filename: '', content: '' },
  file_read: { path: '' },
  file_list: { directory: '' },
  file_delete: { path: '' },
  file_download: { url: '', filename: '', folder: '', maxSizeMb: '100' },
  email_send: { to: '', subject: '', body: '', fromName: '', attachments: '', account: '' },
  text: { text: '' },
  translate: { text: '', to: '', from: '', emitFailFlag: 'false' },
  stock: { symbol: '', period: '', date: '' },
  forex: { base: 'USD', target: '', amount: '', precision: '4', period: '', date: '' },
  weather: { location: '', units: 'metric', date: '', hours: '' },
  air_quality: { location: '', source: 'auto' },
  calendar: { calendar: '', range: 'today', days: '7', maxEvents: '20', emitFailFlag: 'false' },
  mail_fetch: {
    folder: '', from: '', keywords: '', unreadOnly: 'false', attachmentsOnly: 'false', onlyNew: 'true', days: '1', limit: '10',
    withBody: 'true', emitFailFlag: 'false', account: '',
  },
  almanac: { date: '', lunar: 'false', leap: 'false', time: '', days: '1', activity: '', zodiac: '', weekends: 'false' },
  tw_invoice: { numbers: '', period: '' },
  app_store: { query: '', store: '', country: '' },
  price_search: { query: '', exclude: '', minPrice: '', maxPrice: '', stores: '', sort: '', limit: '', track: 'false' },
  random: { min: '1', max: '100', count: '1', unique: 'false' },
};

export const SKILL_TYPES = Object.keys(DEFAULT_SKILL_CONFIG) as SkillType[];

export const SKILLS_WITHOUT_OUTPUT_KEY: SkillType[] = ['comment', 'if', 'end_if', 'end_loop', 'break', 'continue', 'stop', 'power', 'restart_app', 'browser_close', 'file_delete', 'file_write', 'file_download', 'capture', 'run', 'delay', 'notify', 'email_send'];

export interface SkillConfigField {
  key: string;
  desc: string;
  required?: boolean;
}

export const BRIEF_MAX_CHARS = 150;

export interface SkillSpec {
  type: SkillType;
  brief: string;
  summary: string;
  fields: SkillConfigField[];
  deliverable?: boolean;
}

const PROVIDER_URL_LIST = Object.values(PROVIDER_URLS).join(', ');

export function isDeliverableSkill(type: string): boolean {
  return SKILL_SPECS.some((spec) => spec.type === type && spec.deliverable === true);
}

export const SKILL_SPECS: SkillSpec[] = [
  {
    type: 'translate',
    brief: 'Use for free machine translation with Microsoft: no model or API key. Translate text into a chosen language.',
    summary: 'Translate plain text with Microsoft. Sends text to Microsoft, line by line without surrounding context; names, tone and jokes may need review. Use llm for contextual translation and translate_subtitle on Free Translate for subtitle files.',
    fields: [
      { key: 'text', desc: 'text to translate; may embed {{variables}}', required: true },
      { key: 'to', desc: 'target language tag, e.g. "zh-TW", "zh-CN", "en", "ja", "ko"', required: true },
      { key: 'from', desc: 'source language tag; blank = automatic detection' },
      { key: 'emitFailFlag', desc: '"true"|"false" — on failure, return empty text and set .isFailed="1" instead of stopping' },
    ],
  },
  {
    type: 'llm',
    brief: "Ask an AI to write, summarize, translate, classify or judge text. Use when the step needs judgement, not data.",
    summary: 'Ask an AI once; keep .text and optionally export several file formats.',
    fields: [
      { key: 'prompt', desc: 'the prompt text; may embed {{variables}}', required: true },
      { key: 'useTools', desc: '"true" = it looks things up itself (web, installed skills); slow. Only when no other step gets the data or the user names a skill' },
      { key: 'skill', desc: 'with useTools: the skill the user named' },
      { key: 'provider', desc: `provider URL, one of [${PROVIDER_URL_LIST}] or "" = default` },
      { key: 'saveToHistory', desc: '"true" also saves the answer as a Markdown history file' },
      { key: 'emitFailFlag', desc: '"true" sets .isFailed=1 on failure and continues instead of aborting' },
      { key: 'useMemory', desc: '"true" adds the flow memory to the prompt; the model appends to it with a "new_memory:" line' },
      { key: 'useUserMemory', desc: '"true" adds what Yobi remembers about the user (read-only); only when the result goes to the user themself' },
      { key: 'attachments', desc: `local file paths, comma/newline-separated (e.g. {{file}}): this run's files or ones in the app output folder. Uploads: ${UPLOAD_CAPABLE_PROVIDER_LABELS}; others send text only` },
      { key: 'exportFormat', desc: 'comma-separated png|webp|pdf (e.g. "png,pdf"); "" = text only' },
      { key: 'exportWidth', desc: '720 (phone)|1000 (standard)|1200 (wide); blank = Card style width' },
      { key: 'exportTitle', desc: 'export heading, accepts {{variables}}; blank = the heading the answer opens with' },
      { key: 'exportFileName', desc: 'file name stem; blank = a unique name' },
      { key: 'exportShowProvider', desc: '"false" hides the provider on the export' },
      { key: 'exportShowTimestamp', desc: '"false" hides the export time' },
      { key: 'palette', desc: `export colour theme — dark: aurora|mint|rose|ocean|sunset|forest|violet|steel|ember; light: dawn|mist|sand|sage|sky|peach|lavender|linen (blank = the user's Card style setting)` },
    ],
  },
  {
    type: 'browser',
    brief: "Read one web page (or several) as text. Use to get an article's body after a list step handed you links.",
    summary: 'Read web pages as visible text, including JavaScript. Accepts a URL, a JSON URL array or a comma/newline list. Use http for JSON APIs. includeImage adds .image on a single URL.',
    fields: [
      { key: 'url', desc: 'the page URL (or list); may embed {{variables}}', required: true },
      { key: 'includeImage', desc: '"true" exposes the og:image cover URL as .image; single URL only (default "false")' },
      { key: 'requireAll', desc: '"true" fails if any page fails or has no text; default "false" keeps readable pages' },
      { key: 'emitFailFlag', desc: '"true" sets .isFailed=1 and empty output on failure instead of aborting; use inside loops' },
    ],
  },
  {
    type: 'browser_open',
    brief: "Use when a site needs sign-in, clicks or typing before data appears: opens a persistent, logged-in page.",
    summary: "Open a live background browser page and return a reusable page handle for interactive automation (login, form fill, click, scrape, screenshot). Exposes {{<outputKey>}} = the page handle id (pass it to browser_js / browser_close), {{<outputKey>.title}} = page title, {{<outputKey>.url}} = current URL. The session is persistent, so a site logged into once (set show:true the first time to sign in manually) stays logged in on later runs. Pair with browser_js to drive the page and a browser_close at the end (any pages left open auto-close when the flow ends).",
    fields: [
      { key: 'url', desc: 'the page URL to open; may embed {{variables}}', required: true },
      { key: 'show', desc: '"true"|"false" — open a visible window (e.g. for a first-time manual login / captcha) instead of in the background (default "false")' },
    ],
  },
  {
    type: 'browser_js',
    brief: "Run JavaScript inside a page opened by browser_open. Use to fill forms, click, read values or screenshot.",
    summary:
      "Run custom JavaScript INSIDE a live page opened by browser_open to fill forms, click buttons, read data, or screenshot. Set page to that step's handle (e.g. {{tab_1}}). The code runs in the page with these async helpers in scope (all selectors are CSS selectors): " +
      "await waitFor(sel, timeoutMs?) -> waits for and returns the element (default 15000ms); " +
      "await fill(sel, value) -> sets an input/textarea/contenteditable value (React-safe); " +
      "click(sel) -> realistic click; read(sel) -> innerText of the first match (or ''); " +
      "readAll(sel) -> array of innerTexts; await sleep(ms); " +
      "await screenshot(name?) -> saves a PNG of the page and returns its file path; plus raw document/window. " +
      "End with `return <value>` to set {{<outputKey>}} (objects are JSON-stringified; undefined/null become '').",
    fields: [
      { key: 'page', desc: 'the page handle from a prior browser_open (e.g. {{tab_1}})', required: true },
      { key: 'code', desc: 'JavaScript to run in the page; use the helpers (waitFor/fill/click/read/readAll/sleep/screenshot) and `return value` to produce the output', required: true },
      { key: 'emitFailFlag', desc: '"true"|"false" — on failure set {{<outputKey>.isFailed}}=1 and continue instead of aborting' },
    ],
  },
  {
    type: 'browser_close',
    brief: "Close a page opened by browser_open. Use as the last browser step of the flow.",
    summary: 'Close a live browser page opened by browser_open, freeing its memory. Set page to the handle (e.g. {{tab_1}}), or "all" to close every page this run opened. Use as the last browser step (pages also auto-close when the flow ends).',
    fields: [{ key: 'page', desc: 'the page handle to close (e.g. {{tab_1}}), or "all"', required: true }],
  },
  {
    type: 'shell',
    brief: "Run a system command and capture its stdout. Use for local CLI work, pipes and redirects.",
    summary: 'Run a local system command and return stdout.',
    fields: [
      { key: 'command', desc: 'the command line; may embed {{variables}}', required: true },
      { key: 'shell', desc: 'shell to run the command in — Windows "cmd"|"powershell"; macOS/Linux a shell path like "/bin/zsh"|"/bin/bash"|"/bin/sh" (blank = the platform default)' },
    ],
  },
  {
    type: 'run',
    brief: "Start an app and carry on without waiting. Use to open a program (an .exe, a .bat/.cmd script, a macOS .app); no output is captured.",
    summary: 'Launch a local program/executable with arguments and continue immediately (fire-and-forget; does not wait or capture output). The path must be the program itself, not a document: it does not open a .pdf/.txt in its default app. The step fails when the program cannot be started. For shell commands with pipes/redirects use "shell" instead.',
    fields: [
      { key: 'path', desc: 'path to the executable; may embed {{variables}}', required: true },
      { key: 'args', desc: 'space-separated arguments; may embed {{variables}} (e.g. "{{a}} {{b}}")' },
    ],
  },
  {
    type: 'js',
    brief: "Transform data between steps in JavaScript. Use to reshape, filter, compare or compute from earlier outputs.",
    summary: 'Run in-process JavaScript to transform data between steps. Prior step outputs are in scope as variables named by their outputKey (e.g. {{http_1}} is available as http_1); use "return value" to set the output. Node built-ins JSON, Math, Date, fetch, URL, Buffer, crypto are available.',
    fields: [
      { key: 'code', desc: 'JavaScript body; reference prior outputs by their outputKey and use "return value" to produce the output', required: true },
    ],
  },
  {
    type: 'clipboard',
    brief: "Read or write the system clipboard: what the user copied, or a result to paste.",
    summary: 'Read from or write to the system clipboard.',
    fields: [
      { key: 'action', desc: '"read"|"write"', required: true },
      { key: 'text', desc: 'text to write when action="write"; may embed {{variables}}' },
    ],
  },
  {
    type: 'rss',
    brief: "Watch an RSS/Atom feed and return only NEW articles. Use for \"tell me when something is published\".",
    summary: 'Fetch an RSS/Atom feed and return only the NEW articles since the previous run (deduplicated across runs) as a JSON array of {title, link}. It returns titles and links only — to summarize an article you must loop over the output and fetch each one with a browser step.',
    fields: [
      { key: 'url', desc: 'the feed URL', required: true },
      { key: 'skip', desc: 'kinds of article NOT to hand on, one per line in the user\'s words ("sponsored posts", "deal roundups"); an AI reads each new item\'s title and summary and drops the matches before the loop. "" = hand on every new article' },
      { key: 'skipProvider', desc: `the provider that judges skip, one of [${PROVIDER_URL_LIST}] or "" for the default provider; unused when skip is ""` },
    ],
  },
  {
    type: 'scraper',
    brief: "Watch a web listing via CSS selectors and return only NEW items. Use when the site has no RSS feed.",
    summary: 'Extract a LIST of items from a web page via CSS selectors, returning only NEW items since the last run as a JSON array of {title, link}. For monitoring listings. (Use browser to read one page as text; use http for APIs.)',
    fields: [
      { key: 'url', desc: 'the page URL', required: true },
      { key: 'itemSelector', desc: 'CSS selector for each item container (optional)' },
      { key: 'titleSelector', desc: 'CSS selector for the title' },
      { key: 'linkSelector', desc: 'CSS selector for the link' },
      { key: 'maxItems', desc: 'max number of new items per run (e.g. "5")' },
    ],
  },
  {
    type: 'search',
    brief: "Search the web for a ranked list of links. Use when you want the links themselves to open next.",
    summary: 'Search the web and return a ranked LIST of results as a JSON array of {title, link, snippet}. Titles/links/snippets only — no page content and no answer: loop over the output and fetch each page with a browser step (or filter with an llm step first). Stateless — results are NOT deduplicated across runs; for "notify me about NEW items" monitoring use rss or scraper instead. An ordinary failure is logged and returns "[]"; if every query is blocked the step fails.',
    fields: [
      { key: 'query', desc: 'the search query; may embed {{variables}}', required: true },
      { key: 'limit', desc: 'max results to return, 1-10 (default "10"; the engine serves at most 10 per query)' },
    ],
  },
  {
    type: 'research',
    brief: "Research a question end-to-end and return a written, cited answer. Use when you want conclusions, not links.",
    summary: 'Research a QUESTION on the web end-to-end in ONE step and return a written, cited answer: it plans several query angles, reads the top pages, ranks them by relevance and synthesizes the result. Give "urls" instead to skip searching and read exactly those pages — the way to summarize several long articles at once, as each is read in full rather than crammed into one prompt. Exposes {{<outputKey>}} = the written answer with [n] citation markers, {{<outputKey>.sources}} = a JSON array of the {title, link} pages it read, and {{<outputKey>.count}} = how many. Use this when you want conclusions; use search when you only need a ranked link list to loop over.',
    deliverable: true,
    fields: [
      { key: 'query', desc: 'the question to research (a question, not keywords); may embed {{variables}}', required: true },
      { key: 'urls', desc: 'optional — read exactly these pages instead of searching: a JSON array of URLs, or a comma/newline separated list. Use it when the pages to read are already known (the user pasted links, or an earlier step produced them)' },
      { key: 'depth', desc: '"standard" (default), "quick" (5 pages + result summaries: much faster, shorter) or "deep" (sub-questions, gaps re-searched: minutes slower); ignored when urls is set' },
      { key: 'sources', desc: 'how many pages to read, 1-8; blank = quick 5, standard 6 on a web provider or 12 on BYOK; ignored by deep' },
      { key: 'emitFailFlag', desc: '"true"|"false" — when the research fails, set {{<outputKey>}}="" and {{<outputKey>.isFailed}}=1 and continue instead of aborting; essential inside a loop' },
    ],
  },
  {
    type: 'gmap_reviews',
    brief: "Google Maps reviews + rating, to judge a shop, restaurant, hotel or clinic.",
    summary: 'Fetch Google Maps reviews for one place as a JSON array of {author, rating, date, text, reply} records ("[]" on failure — failures are logged and never abort the flow), PLUS the place-level aggregate (overall stars, review count, star breakdown) on sub-variables, listed under OUTPUT. Accepts share links (maps.app.goo.gl) and full place URLs. sort "mixed" (default) samples newest 50% + lowest 25% + highest 25% and dedups, so both positive and negative reviews are always represented; single sorts are also available. Snapshot query — no cross-run dedup; feed the array plus the aggregate into an llm step for analysis, or loop over the array.',
    fields: [
      { key: 'url', desc: 'Google Maps place URL or share link; may embed {{variables}}', required: true },
      { key: 'sort', desc: '"mixed" (default; balanced good+bad sample), "relevant", "newest", "highest", or "lowest"' },
      { key: 'count', desc: 'target number of reviews, 10-300 (default "100"); fewer are returned when the place has fewer' },
    ],
  },
  {
    type: 'youtube',
    brief: "A YouTube video's transcript and title, to summarize or search what was said.",
    summary: "Fetch a YouTube video's transcript AND title. Exposes {{<outputKey>}} = transcript (empty if no captions), {{<outputKey>.title}} = video title, {{<outputKey>.image}} = thumbnail URL, and {{<outputKey>.isFailed}} = \"0\" on success / \"1\" on failure (no captions / invalid URL). Follow with an if on {{<outputKey>.isFailed}} to branch on success/failure, then an llm step referencing {{<outputKey>}} and {{<outputKey>.title}} to summarize it.",
    fields: [
      { key: 'url', desc: 'the YouTube video URL (watch / youtu.be / shorts); may embed {{variables}}', required: true },
      { key: 'fallbackProvider', desc: 'a Gemini API key the user picks in the editor; when the video has no captions, Gemini watches it and transcribes it instead. Leave ""' },
    ],
  },
  {
    type: 'youtube_info',
    brief: `Use to offer a quality menu before youtube_download: reads a video link and optional quality word, lists the qualities.`,
    summary: `Parse what the user typed after a command (a ${VIDEO_SITE_NAMES} link, optionally followed by a quality such as 720 / 4k / best, "mp3" or "summary") and read its title, channel, length, cover and every quality with its size — no download tools needed. {{<outputKey>.quality}} is "" when the user gave no quality (show {{<outputKey>.buttons}} as a menu), "summary", "best", "mp3" or a number. Typical shape: youtube_info -> if quality is_empty (bot with buttons, stop on quality) -> if quality equals summary (youtube -> llm -> bot) -> stop on download -> youtube_download -> bot.`,
    fields: [
      { key: 'input', desc: 'the text to read, normally the command input, e.g. {{input}}', required: true },
      { key: 'destination', desc: '"auto" (default — Telegram when a Telegram bot command started the flow, otherwise this computer) | "telegram" | "local" — decides which sizes count as over what the Telegram bot can send' },
      { key: 'emitFailFlag', desc: `"true"|"false" — on failure (not a supported video link, live video, page unreadable) set {{<outputKey>.isFailed}}=1 and continue instead of aborting` },
    ],
  },
  {
    type: 'youtube_download',
    brief: `Use to send a video through the bot or save it on this computer: downloads it at an exact quality.`,
    summary: `Download one ${VIDEO_SITE_NAMES} video at an exact quality (needs the download tools the user installs once in Yobi; a missing quality fails and lists the available ones). Quality "mp3" = the sound alone ("title.mp3"; bot attachmentType "audio"); "srt" = the subtitles ("title.srt"; no tools; attachmentType "document"). A video is saved in the folder as "title (720p).mp4"; {{<outputKey>}} = its PATH, also the magic {{file}} for a later bot step (attachmentType "video"). With destination telegram a file over what the bot can send (50 MB, or 2 GB once the user set up large uploads) is only saved and {{<outputKey>.savedLocally}} = "1" — branch on it and send {{<outputKey>.summary}} as text. A bot user without the admin right may only download up to 100 MB (larger fails; "best" = the best that fits).`,
    fields: [
      { key: 'url', desc: `the video link, e.g. {{info.url}}`, required: true },
      { key: 'quality', desc: 'a quality number such as "720", "best", "mp3" or "srt"; e.g. {{info.quality}}', required: true },
      { key: 'destination', desc: '"auto" (default — Telegram when a Telegram bot command started the flow, otherwise this computer) | "telegram" (also hand the file to a bot step when it fits) | "local" (only save to the folder)' },
      { key: 'folder', desc: 'where the video is saved; blank = Downloads/Yobi (files there are deleted after the time set in Settings), a relative path goes inside it' },
      { key: 'emitFailFlag', desc: '"true"|"false" — on failure set {{<outputKey>.isFailed}}=1 and continue; "true" inside a loop' },
    ],
  },
  {
    type: 'sticker_store',
    brief: `Use to turn a LINE STORE (stickers, emoji, theme) or Kakao emoticon link into a zip, a Telegram sticker or emoji set, or its facts.`,
    summary: `Read one sticker shop product from its link: LINE STORE (store.line.me sticker, emoji or theme shop, or a line.me/S/ share link) or Kakao (e.kakao.com/t/<name>, or an emoticon.kakao.com/items/ share link). The input is the link plus an optional word: alone = its facts and a menu; "zip" = its pictures saved as "title.zip" ({{<outputKey>.file}} = its PATH, also the magic {{file}}, attachmentType "document"); "sticker" (any pack, not a theme) = a Telegram sticker set under the user's Telegram bot ({{<outputKey>.link}}; needs a Telegram bot and the user's own paired account; animated packs need the download tools); "emoji" (LINE emoji pack, Kakao pack) = a Telegram custom emoji set (Premium only). LINE name and message packs are not supported.`,
    fields: [
      { key: 'input', desc: 'the product link and optional word, e.g. {{input}}, "https://store.line.me/stickershop/product/38043 zip" or "https://e.kakao.com/t/<name> sticker"', required: true },
      { key: 'folder', desc: 'where the zip is saved; blank = Downloads/Yobi (files there are deleted after the time set in Settings), a relative path goes inside it' },
    ],
  },
  {
    type: 'youtube_subs',
    brief: "Watch a list of YouTube channels and return only NEW videos. Use to build a subscription digest.",
    summary: "Monitor a LIST of YouTube channels (a subscription list) and return only NEW videos since the previous run (see OUTPUT for the per-item shape). Resolves each channel's RSS feed from a handle/URL/channelId and de-duplicates across runs; a newly-added channel is seeded with only its latest video so adding channels never floods. Follow with a loop over the array (loopVar e.g. \"video\"), then a youtube step on {{video.link}} to fetch each transcript.",
    fields: [
      { key: 'channels', desc: 'one channel per line: an @handle (e.g. @askvinh) or an https URL (a channel URL like https://www.youtube.com/@handle or /channel/UC..., or a feeds/videos.xml RSS URL)', required: true },
      { key: 'perChannel', desc: 'how many latest videos to take per channel (default "3")' },
      { key: 'skipShorts', desc: '"true"|"false" — exclude YouTube Shorts (/shorts/ URLs), keeping only regular videos (default "true")' },
    ],
  },
  {
    type: 'x_posts',
    brief: 'Watch a list of X (Twitter) accounts and return only NEW posts. Use to follow people on X.',
    summary: "Monitor a LIST of X (Twitter) accounts and return only NEW posts since the previous run (see OUTPUT for the per-item shape), de-duplicated across runs; a newly-added account is seeded with only its latest post so adding accounts never floods. Each item already carries the post's full text. Signed out, X shows only each account's newest few posts, so poll often enough for busy accounts. Follow with a loop over the array (loopVar e.g. \"post\"), then an x_thread step on {{post.link}} when the replies are wanted too.",
    fields: [
      { key: 'accounts', desc: 'one account per line: an @handle (e.g. @nasa) or an x.com / twitter.com profile URL', required: true },
      { key: 'perAccount', desc: 'how many latest posts to take per account (default "5")' },
    ],
  },
  {
    type: 'x_thread',
    brief: 'Use to analyze one X (Twitter), Threads, Facebook, TikTok, PTT, Bluesky, Zhihu or other social post and how people replied to it.',
    summary: 'Read one social post (any site named under .platform) and the replies the site shows under it (author, time, text and link for each). Signed out, X shows only about 3 top replies per post, Threads its first 10, Instagram 15, Facebook and TikTok up to 40. Usually placed inside a loop over x_posts output with url {{post.link}}, followed by an llm step that analyzes {{<outputKey>}}.',
    fields: [
      { key: 'url', desc: 'the post URL (https://x.com/<account>/status/<id>, or a post, reel or video link of another site); may embed {{variables}}', required: true },
      { key: 'maxReplies', desc: 'at most this many replies (default "20"; "0" = the post only)' },
      { key: 'emitFailFlag', desc: '"true"|"false" — when the post cannot be read, set {{<outputKey>}}="" and {{<outputKey>.isFailed}}=1 and continue instead of aborting; essential inside a loop' },
    ],
  },
  {
    type: 'x_media',
    brief: 'Use to forward an X (Twitter), Threads, Instagram, TikTok, Bluesky, Pinterest or other social post to a chat or save its videos and photos.',
    summary: 'Read the X, Threads, Instagram, Facebook, TikTok, Bluesky, Pinterest or other social post (or Instagram story, signed in) linked in the text (other words become .prompt) and fetch its videos, GIFs and photos (else the quoted post\'s). telegram: files for a bot step (attachment {{<outputKey>}}; several = one album); line: the site\'s https URLs (bot preview {{<outputKey>.previews}}), but a TikTok video is saved to the folder and LINE gets its cover; local: saved to the folder. With a .prompt nothing is fetched; with a reader too, Gemini watches the first video into .videoText.',
    fields: [
      { key: 'input', desc: 'the text holding the post link, normally the command input {{input}}', required: true },
      { key: 'destination', desc: '"auto" (default — the Telegram or LINE chat that started the flow, otherwise this computer) | "telegram" | "line" | "local"' },
      { key: 'folder', desc: 'where downloaded files go; blank = Downloads/Yobi (files there are deleted after the time set in Settings), a relative path goes inside it' },
      { key: 'reader', desc: 'a Gemini API key the user picks in the editor, or "auto" for the first one set up; blank = never watch the video. Leave ""' },
      { key: 'emitFailFlag', desc: '"true"|"false" — on failure set {{<outputKey>.isFailed}}=1 and continue; "true" inside a loop' },
    ],
  },
  {
    type: 'ptt_board',
    brief: 'Use to watch one PTT board for NEW articles, optionally by title keyword or net push score (e.g. Gossiping at 80 or more).',
    summary: "Read one PTT (www.ptt.cc) board's first page — its 20 newest articles, or PTT's own search when a keyword or score is set — and return only the articles NEW since the previous run (see OUTPUT); the first run returns only the newest. One board per step. The score is PTT's NET score (pushes minus boos). The keyword is ONE literal title substring, spaces included — not separate words. No author filter. Items carry no article text: loop, then x_media on {{post.link}} to forward the article, or x_thread to read it with its pushes.",
    fields: [
      { key: 'board', desc: 'the board name, e.g. "Gossiping", "Lifeismoney", "Stock" (any case)', required: true },
      { key: 'keyword', desc: 'one literal substring of the title, e.g. "[情報]"; blank = any title' },
      { key: 'scoreMode', desc: '"none" (default) | "push" (net score >= score) | "boo" (net score <= -score: booed articles)' },
      { key: 'score', desc: 'with push or boo: a whole number 1-100 (100 = 爆)' },
    ],
  },
  {
    type: 'x_trends',
    brief: "Use for an X (Twitter) trends digest: what is trending now, with the top posts under each. Needs the user's X sign-in.",
    summary: "What X's Explore › Trending tab lists right now for the signed-in account's region, in X's order: each trend's name, its context (where or what it trends in), and the top posts X shows when the trend is opened — who wrote them, their text and likes (see OUTPUT). A snapshot — no cross-run dedup. Needs the user signed in to X in Yobi; signed out the step fails and says so. Feed the array into one llm step for a digest.",
    fields: [
      { key: 'maxItems', desc: 'at most this many trends (default "20")' },
      { key: 'postsPerTrend', desc: 'top posts read under each trend (default "5", at most "20"; "0" = the trend names only)' },
    ],
  },
  {
    type: 'sysinfo',
    brief: "This computer's specs, network and public IP, and its live state: CPU/GPU usage, GPU temperature, laptop and Bluetooth device batteries.",
    summary: 'Collect local system/hardware/network info (OS, CPU, memory, GPU, motherboard, BIOS, disks, displays, network) and its live state (usage, GPU temperature, batteries). "json" format returns a grouped/nested document. Great as input for a following llm step to analyze.',
    fields: [
      { key: 'format', desc: '"text" (human-readable) | "json" (grouped/nested: system/live/cpu/memory/gpu/displays/motherboard/storage/network)' },
      { key: 'fields', desc: `comma-separated keys; list every one you want. Standard set: "${SYSINFO_DEFAULT_FIELDS.join(',')}" (cpuCores = logical processors/threads). Hardware: manufacturer,cpuSpeed,memoryType,memoryModules,graphics,displays,motherboard,bios,disks,volumes,printers. Network: publicIp (asks an external service),macAddress,gateway,netInterface,networkAdapters,dns. Live: cpuUsage,gpuUsage (%),gpuTemp (°C),gpuMemoryUsed,battery (laptop %),batteryCharging,deviceBatteries (Bluetooth mouse, phone…),lowBatteryDevices (names of those connected at or below lowBatteryPercent)` },
      { key: 'lowBatteryPercent', desc: `level for lowBatteryDevices, 1-100 (default "${DEFAULT_LOW_BATTERY_PERCENT}")` },
    ],
  },
  {
    type: 'http',
    brief: "Call a REST/JSON API or webhook with any method, headers and body. Use for APIs; browser is for human pages.",
    summary: 'Call an API/endpoint and return the RAW response body. The only fetch skill with custom method/headers/body — use it for REST/JSON APIs, authenticated requests, and webhooks. NOT for reading human web pages — use browser.',
    fields: [
      { key: 'method', desc: '"GET"|"POST"|"PUT"|"PATCH"|"DELETE"' },
      { key: 'url', desc: 'the request URL; may embed {{variables}}', required: true },
      { key: 'headers', desc: 'optional JSON object of request headers, e.g. {"Authorization":"Bearer x"}' },
      { key: 'body', desc: 'optional request body for POST/PUT/PATCH; may embed {{variables}}' },
    ],
  },
  {
    type: 'bot',
    brief: "Send a Telegram/LINE/Discord/Slack message, optionally with a file or photo. Use to deliver a result to the user's phone.",
    summary: "Send a message through the user's chat bot. The bots, their tokens and the paired chats are already set up in Yobi — never ask for a token or a chat ID. With an attachment the message becomes its caption, trimmed to Telegram's 1024-char limit so photo and caption arrive as ONE message.",
    fields: [
      { key: 'message', desc: 'the message text (the caption when attachment is set); may embed {{variables}}', required: true },
      { key: 'platform', desc: '"telegram"|"line"|"lineSelf"|"discord"|"slack"|"auto" — which bot sends it; set it whenever the request names one ("lineSelf" = LINE PC, sent as the user themself). "auto" (default) answers on the bot that triggered the flow and uses Telegram otherwise' },
      { key: 'account', desc: 'lineSelf only: account to send as (label or email); "" = LINE for PC' },
      { key: 'chatIds', desc: 'who receives it: "me" (the user), a recipient\'s name as the request gives it (Yobi looks it up among the paired chats — never invent an ID), "all" (everyone paired), or {{bot.triggerChatId}} (whoever sent the bot command); comma-separate several; "" when the request does not say' },
      { key: 'attachment', desc: 'optional file — a local path in the app output folder (e.g. {{file}}) or an http(s) URL (e.g. {{browser_1.image}}); empty = text only' },
      { key: 'attachmentType', desc: '"auto"|"photo"|"document"|"video"|"audio"; "auto" (default) sends an image URL as a photo, else a document, judging local files by extension/content; "video" plays an .mp4 in Telegram, "audio" an .mp3/.m4a. Telegram takes local files up to 50 MB, or 2 GB once large uploads are set up' },
      { key: 'preview', desc: 'LINE video poster per attachment line, e.g. {{<x_media>.previews}}; else ""' },
      { key: 'buttons', desc: 'optional tappable choices, one per line as "label | input" (e.g. {{info.buttons}}). Tapping one reruns THIS flow\'s bot command with that input — only for a flow started by a bot command; LINE shows them as text' },
      { key: 'emitFailFlag', desc: '"true"|"false" — on send failure set {{<outputKey>.isFailed}}=1 and continue instead of aborting the flow' },
    ],
  },
  {
    type: 'delay',
    brief: "Wait a number of milliseconds. Use to pace a loop or let a slow page settle.",
    summary: 'Pause the flow for a number of milliseconds.',
    fields: [
      { key: 'delayMs', desc: 'milliseconds to wait (default 1000, max 3600000 = 1 hour)' },
    ],
  },
  {
    type: 'notify',
    brief: "Show a desktop notification on this computer.",
    summary: 'Show a desktop notification (system toast); also recorded in the flow run log.',
    fields: [
      { key: 'title', desc: 'notification title' },
      { key: 'body', desc: 'notification body; may embed {{variables}}' },
    ],
  },
  {
    type: 'capture',
    brief: "Screenshot the primary screen to an image file. Use to record what is on screen; the path lands in {{file}}.",
    summary: 'Capture a screenshot of the primary screen and save it to an image file — a terminal action with no outputKey. To send or delete the shot in a later step (e.g. a bot upload to Telegram or a file_delete), reference {{file}} = the path of the most recently produced file.',
    fields: [
      { key: 'format', desc: '"png"|"jpg"' },
      { key: 'output', desc: 'destination folder to save the screenshot into; blank = the app output folder' },
    ],
  },
  {
    type: 'share',
    brief: "Turn markdown into a PDF/PNG/WebP file or an encrypted share link. Use when the user wants a document or link.",
    summary: 'Turn markdown into a PDF / PNG / WebP file, or (format "text") an encrypted PrivateBin paste link. No AI call. For a file, {{<outputKey>}} and {{file}} are the written path, so a following bot / email_send / file_delete / llm step can use it; for a link, {{<outputKey>}} is the URL and {{file}} is NOT set. Use this (not file_write) for a PDF, a picture of some text, a document to send, or a share link. {{<outputKey>.summary}} is a ready-to-send one-line description.',
    fields: [
      { key: 'content', desc: 'the markdown to share; may embed {{variables}}', required: true },
      { key: 'format', desc: '"pdf"|"png"|"webp" for a file, "text" for a share link; "zippdf"|"zippng"|"zipwebp" also zip it. Blank = pdf' },
      { key: 'zip', desc: '"true"|"false" — files only: wrap it in a .zip (chat apps re-encode a bare image but pass a .zip through)' },
      { key: 'width', desc: 'files only: render width in px — 720 (phone), 1000 or 1200 (wide); blank = 1000' },
      { key: 'title', desc: 'files only: document heading; blank = the heading the content opens with' },
      { key: 'filename', desc: 'files only: file name stem; supports {date}/{time}/{datetime}/{rand}; blank = auto' },
      { key: 'palette', desc: `files only: colour scheme, e.g. "linen" (light document) or "aurora" (dark card); blank = ${DEFAULT_CAPTURE_PALETTE}` },
      { key: 'backgroundStyle', desc: 'files only: "solid"|"gradient"|"silk"; blank = gradient' },
      { key: 'expire', desc: 'format "text" only: link lifetime — "5min"|"10min"|"1hour"|"1day"|"1week"|"1month"|"1year"|"never"; blank = the user\'s share setting' },
      { key: 'burnAfterReading', desc: 'format "text" only: "true"|"false" — destroy the paste after it is opened once' },
      { key: 'emitFailFlag', desc: '"true"|"false" — on failure set {{<outputKey>.isFailed}}=1 and continue instead of aborting' },
    ],
  },
  {
    type: 'power',
    brief: "Shut down, restart, sleep, lock, hibernate or sign out of this computer. Use as the final step.",
    summary: 'Perform a local power / session action (shut down, restart, sign out, sleep, lock, hibernate). Side-effect only; use as the final step. Destructive actions take effect immediately.',
    fields: [
      { key: 'action', desc: '"shutdown"|"restart"|"logout"|"sleep"|"lock"|"hibernate"; "" or omitted does nothing' },
    ],
  },
  {
    type: 'restart_app',
    brief: "Restart Yobi itself, not the computer. Use as the final step after changing something read at startup.",
    summary: 'Restart the Yobi app itself (NOT the computer — use power for that). The app closes and relaunches automatically, interrupting any running flow. Side-effect only, no outputKey; use as the final step. Empty config.',
    fields: [],
  },
  {
    type: 'stop',
    brief: "Halt when a value is empty — stops the flow at top level, skips the item inside a loop. Use after a list step.",
    summary: 'Gracefully halt when a value resolves to "" or "[]": at the top level it stops the whole flow, inside a loop it skips the current item and continues with the next. A non-empty value simply passes through (no outputKey — nothing to chain). Useful right after rss/scraper/search/gmap_reviews to skip empty runs.',
    fields: [{ key: 'value', desc: 'the value to test; flow stops when it resolves to "" or "[]"', required: true }],
  },
  {
    type: 'loop',
    brief: "Repeat the following steps once per item of a JSON array. Use to handle a list one entry at a time.",
    summary: 'Repeat every following step (until the matching end_loop) once per item of a JSON array.',
    fields: [
      { key: 'input', desc: 'a JSON array (usually {{<prev outputKey>}})', required: true },
      { key: 'loopVar', desc: 'iteration variable name, default "item" (use {{item}} / {{item.field}} inside)' },
      { key: 'limitIterations', desc: '"true"|"false" — cap the number of iterations' },
      { key: 'maxIterations', desc: 'max iterations when limitIterations="true" (e.g. "5")' },
    ],
  },
  {
    type: 'end_loop',
    brief: "Closes a loop block. Every loop needs exactly one.",
    summary: 'Closes a loop block. Must pair with a preceding loop. Empty config, no outputKey.',
    fields: [],
  },
  {
    type: 'if',
    brief: "Run the following steps only when a condition holds. Use to branch, most often on an isFailed flag.",
    summary: 'Run the steps until the matching end_if only when the condition holds. Empty config aside from the comparison; no outputKey.',
    fields: [
      { key: 'left', desc: 'left value; may embed {{variables}}', required: true },
      { key: 'operator', desc: `${IF_OPERATORS.map((operator) => `"${operator}"`).join('|')}. *_than: bare numbers only`, required: true },
      { key: 'right', desc: 'compared value' },
    ],
  },
  {
    type: 'end_if',
    brief: "Closes an if block. Every if needs exactly one.",
    summary: 'Closes an if block. Must pair with a preceding if. Empty config, no outputKey.',
    fields: [],
  },
  {
    type: 'break',
    brief: "Leave the loop entirely. Use inside an if to stop iterating early.",
    summary: 'Exit the current loop entirely (stop iterating) and resume at the step after the matching end_loop. Only valid inside a loop; place it inside an if/end_if to make it conditional. Empty config, no outputKey.',
    fields: [],
  },
  {
    type: 'continue',
    brief: "Skip the rest of this iteration and move to the next item. Use inside an if to drop a bad entry.",
    summary: 'Skip the rest of the current loop iteration and move on to the next item. Only valid inside a loop; place it inside an if/end_if to make it conditional. Empty config, no outputKey.',
    fields: [],
  },
  {
    type: 'comment',
    brief: "A note for whoever reads the flow; never runs. Use to explain a section.",
    summary: 'Documentation only — never executes. No outputKey.',
    fields: [{ key: 'note', desc: 'the note text' }],
  },
  {
    type: 'text',
    brief: "Define a fixed or templated string for later steps. Use to compose a message or hold a constant.",
    summary: 'Define a fixed or templated text value and expose it as {{<outputKey>}} for later steps to reuse. The text may embed {{variables}}, so it also composes/formats a string from earlier outputs. Sent to a bot step it is delivered as a text message — use file_write if you need it as a file.',
    fields: [
      { key: 'text', desc: 'the text content; may embed {{variables}}', required: true },
    ],
  },
  {
    type: 'file_write',
    brief: "Write text to a local file. Use to save a result; the path lands in {{file}} for a later send or delete.",
    summary: 'Write text to a local file — a terminal action with no outputKey. If a later step needs to act on the file (e.g. a bot step uploading it to Telegram, or a file_delete), it references {{file}} = the path of the most recently written/captured file. Parent folders are created automatically.',
    fields: [
      { key: 'content', desc: 'the text content to write; may embed {{variables}}', required: true },
      { key: 'filename', desc: 'file name; blank auto-generates a unique date+random name. Tokens: {date} {time} {datetime} {rand}. Without an extension, ".txt" is added.' },
      { key: 'folder', desc: 'destination folder; blank uses the app output folder. A relative path is resolved under the output folder.' },
    ],
  },
  {
    type: 'file_read',
    brief: "Read a local text or PDF file. Use to pull in notes, a config, a list or an invoice PDF.",
    summary: 'Read a local text file, or the text of a PDF with a "--- page N ---" line before each page. A scanned PDF (no text layer) fails.',
    fields: [
      { key: 'path', desc: 'the file path to read (~ = home directory); may embed {{variables}}', required: true },
    ],
  },
  {
    type: 'file_list',
    brief: "List a folder's files. Use to walk a directory with a loop.",
    summary: 'List the files in a local directory (non-recursive, files only) as a JSON array of {title, link} (title = file name, link = full path). Follow with a loop over the array using {{item.title}} / {{item.link}}.',
    fields: [
      { key: 'directory', desc: 'the directory path to list (~ = home directory); may embed {{variables}}', required: true },
    ],
  },
  {
    type: 'file_delete',
    brief: "Delete a local file. Use after a step consumed it, to clean up a temporary file.",
    summary: 'Delete a local file (no error if it is already gone). Place it after a step that consumed the file — e.g. after a bot upload — to clean up a temporary file. Side-effect only, no outputKey.',
    fields: [
      { key: 'path', desc: 'the file path to delete; usually {{file}}, the file the latest file step made (file_write has no output key of its own)', required: true },
    ],
  },
  {
    type: 'email_send',
    brief: "Send an email over SMTP. Use to deliver a result by mail; the mail account is set in Settings › Connectors › Mail, not in the flow.",
    summary: 'Send an email over SMTP from the mail account the user set in Settings › Connectors › Mail; every mail step shares it and it is never part of the flow config. Side-effect only.',
    fields: [
      { key: 'to', desc: 'recipient email address(es), comma-separated; may embed {{variables}}', required: true },
      { key: 'subject', desc: 'the email subject; may embed {{variables}}', required: true },
      { key: 'body', desc: 'the email body as Markdown, sent formatted with a plain-text copy (raw HTML shows as text); may embed {{variables}}' },
      { key: 'fromName', desc: 'optional sender display name (the address is the mail account\'s)' },
      { key: 'account', desc: 'which of the user\'s mail accounts sends it, by its address; "" = their default account' },
      { key: 'attachments', desc: 'optional local file paths to attach (comma or newline separated) — typically {{file}} from an earlier share/capture/file_write/file_download step. Only files produced by this run or living in the app output folder are allowed, and URLs are NOT accepted: download one with file_download first, then attach {{file}}. A file that cannot be attached fails the step rather than sending the mail without it' },
    ],
  },
  {
    type: 'stock',
    brief: "Get a stock or index quote, or its history over a period (change, high/low, volume). Use for price checks, trends and market alerts.",
    summary: "Get a stock/equity quote (data source: Yahoo Finance, no API key). Market = symbol suffix: US tickers as-is (AAPL), Taiwan .TW (2330.TW) / .TWO (OTC), indices ^ (^TWII). With period or date each quote also carries its price history from daily closes, summarised in code. A bad symbol sets {{<outputKey>.isFailed}}=1; an unreadable period or date fails the step.",
    fields: [
      { key: 'symbol', desc: 'one symbol, or several comma/newline-separated (e.g. "AAPL", "2330.TW")', required: true },
      { key: 'period', desc: 'optional history window: "5d", "1mo", "3mo", "6mo", "1y", "5y", "ytd", a start "YYYY-MM-DD", or "A..B"; up to 10 years' },
      { key: 'date', desc: 'optional day to read the close of (nearest trading day on or before it); without period, history runs from it to today' },
    ],
  },
  {
    type: 'forex',
    brief: "Get an exchange rate and an optional converted amount, or its history over a period. Use for currency alerts, conversions and trends.",
    summary: "Get a foreign-exchange rate (and optional converted amount), quoted near-live (data source: Yahoo Finance, falling back to open.er-api.com's once-daily table; no API key). {{<outputKey>}} = a JSON object plus sub-vars {{<outputKey>.rate/.converted/.amount/.base/.target/.asOf/.session/.previousClose/.changePct/.isFailed}}. With period or date it adds the rate history from Yahoo only, no fallback. An unknown currency sets {{<outputKey>.isFailed}}=1; an unreadable period or date fails the step. For a \"tell me when it hits X\" alert, follow this with a js comparison and an on_change step so a rate parked past the threshold does not re-notify on every run.",
    fields: [
      { key: 'base', desc: 'base currency ISO code (e.g. USD)', required: true },
      { key: 'target', desc: 'target currency ISO code (e.g. TWD)', required: true },
      { key: 'amount', desc: 'optional amount of base to convert; blank = 1 (rate only)' },
      { key: 'precision', desc: 'decimal places for rate/converted in the output (default "4")' },
      { key: 'period', desc: 'optional history window, as for stock: "1mo", "3mo", "1y", "ytd", a start "YYYY-MM-DD", or "A..B"' },
      { key: 'date', desc: 'optional day to read the rate of (nearest trading day on or before it); without period, history runs from it to today' },
    ],
  },
  {
    type: 'weather',
    brief: "Get current weather, or an hourly forecast (rain %, feels-like, wind) for a date up to 2 weeks ahead. Taiwan places in Chinese, others in English.",
    summary: "Get the weather for a place NAME (data source: Open-Meteo + geocoding, no API key). Blank date and hours = current conditions plus today's high/low/rain chance. A date or span gives per-day summaries plus an hourly table in the place's local time: forecast up to 14 days ahead, model data up to 92 days back, 16 days per step.",
    fields: [
      { key: 'location', desc: 'place name, e.g. "Tokyo" or "Paris, France"', required: true },
      { key: 'units', desc: '"metric" (°C, km/h, mm) | "imperial" (°F, mph, inch)' },
      { key: 'date', desc: 'blank = now; a day "YYYY-MM-DD", "tomorrow" or "+N" (days from today), or a span "A..B"' },
      { key: 'hours', desc: 'optional local hour window for each day, e.g. "13-18" (inclusive, 0-23); alone = today' },
    ],
  },
  {
    type: 'air_quality',
    brief: "Current air quality (AQI) and pollutants for a place. Taiwan places in Chinese, others English.",
    summary: 'Get the current air quality for a place NAME — AQI plus the pollutant concentrations behind it. Worldwide via Open-Meteo with no API key; a location in Taiwan additionally reads the nearest Ministry of Environment ground station when the user has saved a (free) MOENV key. Keep a Taiwan place in Chinese as given (e.g. "高雄鳳山"); name other places in English.',
    fields: [
      { key: 'location', desc: 'place name, e.g. "高雄鳳山" or "Delhi, India"', required: true },
      { key: 'source', desc: '"auto" (default — Taiwan places use the MOENV station when a key is saved, everywhere else uses Open-Meteo) | "global" (always Open-Meteo) | "taiwan" (force the MOENV station; falls back to Open-Meteo with no key)' },
    ],
  },
  {
    type: 'calendar',
    brief: "Use for a schedule or agenda: today's, tomorrow's or the next days' events from a calendar set up in Yobi.",
    summary: 'List the events of a calendar set up in Yobi\'s settings (an iCloud, Fastmail, Nextcloud or other CalDAV account, or an .ics feed such as a Google Calendar secret iCal address; no API key), or of all of them merged, that overlap a window of local days. Recurring events are expanded, cancelled ones left out, times are this computer\'s. {{<outputKey>}} is a JSON array to loop over, "[]" on an empty day so a stop step can end the flow; {{<outputKey>.text}} is the same events as ready lines for an llm prompt. Typical shape: calendar -> llm -> bot.',
    fields: [
      { key: 'calendar', desc: 'the calendar\'s name as the user calls it; "" when they did not name one, which reads every calendar. Never an address — Yobi keeps those' },
      { key: 'range', desc: '"today" (default) | "tomorrow" | "days" (today and the following days, see days)' },
      { key: 'days', desc: 'with range "days": how many days counting today, 1-31 (default "7")' },
      { key: 'maxEvents', desc: 'at most this many events, earliest first (default "20")' },
      { key: 'emitFailFlag', desc: '"true"|"false" — when no calendar is set up or it cannot be read, set {{<outputKey>.isFailed}}=1 and continue' },
    ],
  },
  {
    type: 'mail_fetch',
    brief: "Use to read the user's own mail, new or by sender or words; the mail account is in Settings › Connectors › Mail.",
    summary: 'Read messages from the mail account set in Settings › Connectors › Mail (IMAP; Gmail, Yahoo, iCloud or any IMAP server with an app password), newest first. With onlyNew each message is returned once across runs, so a schedule every few minutes reports each new mail exactly once. {{<outputKey>}} is a JSON array to loop over, "[]" when nothing matched so a stop step can end the flow; {{<outputKey>.text}} is the same messages (sender, subject, time, body) ready for an llm prompt — mail is written by strangers, so fence it as data in the prompt. Typical shape: mail_fetch -> stop -> llm -> bot.',
    fields: [
      { key: 'from', desc: 'only mail whose sender contains one of these, comma-separated (an address, a domain or a name); "" = anyone' },
      { key: 'keywords', desc: 'only mail whose subject or body contains one of these words, comma-separated; "" = any' },
      { key: 'onlyNew', desc: '"true" (default) = each message once across runs; "false" = everything in the window every run' },
      { key: 'days', desc: 'look back this many days, 1-60 (default "1")' },
      { key: 'unreadOnly', desc: '"true" = only unread mail (default "false")' },
      { key: 'attachmentsOnly', desc: '"true" = only mail with attachments (default "false")' },
      { key: 'folder', desc: 'folder or Gmail label; "" = the inbox' },
      { key: 'account', desc: 'which of the user\'s mail accounts to read, by its address; "" = all of them' },
      { key: 'limit', desc: 'at most this many messages, newest first, 1-20 (default "10")' },
      { key: 'withBody', desc: '"true" (default) = include each body (cut at 4,000 characters); "false" = sender, subject and time only' },
      { key: 'emitFailFlag', desc: '"true"|"false" — when no mailbox is set up or it cannot be read, set {{<outputKey>.isFailed}}=1 and continue' },
    ],
  },
  {
    type: 'almanac',
    brief: "Use for the lunar date or the farmer's almanac (農民曆/黃曆): a day's 宜忌, clash, lucky hours, or finding good days for an activity.",
    summary: "The Chinese farmer's almanac (農民曆) for a date, computed locally: lunar date, stems and branches, zodiac, 黃道/黑道, 宜/忌, lucky hours, clash and evil direction, 建除 officer, mansion, god directions, Na Yin, spirits, Peng Zu taboos, fetus god, solar term, lunar festival. Never guess a lunar date or almanac entry. Filters find good days over up to a year.",
    fields: [
      { key: 'date', desc: '"" (today) | "tomorrow" | "YYYY-MM-DD" | month "YYYY-MM" | year "YYYY" | "A to B" (each lunar if lunar "true")' },
      { key: 'lunar', desc: '"true" when date is LUNAR (中秋 = "2026-08-15"); default "false"' },
      { key: 'leap', desc: 'with lunar: "true" for the leap (閏) month; default "false"' },
      { key: 'time', desc: '"HH:MM" on one day: adds that 時辰 (pillar, luck, 宜忌) and the 八字 of the moment — a birth time gives the person\'s 八字' },
      { key: 'days', desc: 'how many days from date, 1-62, or up to 366 with a filter below (default "1"); finding good days with no span named = the next 30' },
      { key: 'activity', desc: 'keep only days listing it under 宜 and not 忌 — an almanac name: 嫁娶 (wedding), 納采 (betrothal), 入宅/移徙 (moving), 開市 (opening), 出行 (travel), 動土/修造 (building, renovation), 理髮 (haircut), 安床, 安葬; blank = none' },
      { key: 'zodiac', desc: 'leave out days that clash (沖) with these signs, e.g. "虎" or "龍,狗" for a couple' },
      { key: 'weekends', desc: '"true" = Saturdays and Sundays only' },
    ],
  },
  {
    type: 'tw_invoice',
    brief: "Use for Taiwan's receipt lottery (統一發票): a period's winning numbers, or whether receipt numbers won.",
    summary: "Taiwan's receipt lottery (統一發票) from the Ministry of Finance's official list (no API key): each period's 特別獎, 特獎 and 頭獎 numbers, draw date and claim window. With numbers it checks each one for every prize, NT$10,000,000 down to NT$200 (六獎), in code — never compare digits yourself. Blank numbers = the winning numbers.",
    fields: [
      { key: 'numbers', desc: 'receipt numbers to check: 8 digits each (an "AB-" track prefix is fine) or just the last 3 for a quick check; several separated by spaces, commas or lines; blank = list the winning numbers' },
      { key: 'period', desc: '"" (default: checking = every period still claimable, listing = the latest) | "latest" | "all" | a period "115-07", "11507", "2026-07" | an invoice date "YYYY-MM-DD" (its two-month period)' },
    ],
  },
  {
    type: 'app_store',
    brief: "Use for a phone app's store price and in-app purchases (App Store or Google Play), from its name or link.",
    summary: "One app's store card in one country, with its link: name, developer, download price and currency, rating, the store's facts and the start of the description. App Store lists each in-app purchase with its price; Google Play shows only their price range, plus ads and installs. A name is looked up with the store's own search and the best match is read; the other matches are listed, and when the found name does not hold the asked words the text opens by asking to check it. Prices differ by country.",
    fields: [
      { key: 'query', desc: 'the app name ("Surge 5") or its link (apps.apple.com/…/id<number>, play.google.com/store/apps/details?id=…); may embed {{variables}}', required: true },
      { key: 'store', desc: '"appstore" (default, iPhone/iPad) | "googleplay" (Android); a link picks its own store' },
      { key: 'country', desc: 'two-letter storefront, e.g. "tw", "us", "jp"; blank = the link\'s, else the user\'s region' },
    ],
  },
  {
    type: 'price_search',
    brief: 'Use to compare a product\'s prices across Taiwan online shops, find the cheapest shop or the usual price, or watch a product for a price drop.',
    summary: 'One product\'s prices across Taiwan online shops, read now in code (no API key): PChome, momo, Yahoo, Ruten, Rakuten, Costco, hypermarket, drugstore and home chains, plus Shopee Mall / Coupang / friDay via a comparison site. A shop that refuses or is down is skipped and named. Gives the offers, lowest / median / average and a unit price when titles state a size. A broad name also returns accessories: narrow with exclude and minPrice. Never estimate a price.',
    fields: [
      { key: 'query', desc: 'brand and model as shops write it ("AirTag", "UCC 咖啡豆"), 1-3 words; may embed {{variables}}', required: true },
      { key: 'exclude', desc: 'comma-separated words; titles holding any are dropped ("保護套,殼,二手")' },
      { key: 'minPrice', desc: 'drop offers below this TWD price' },
      { key: 'maxPrice', desc: 'drop offers above this TWD price' },
      { key: 'stores', desc: 'blank = all | some of: pchome, momo, yahoo, ruten, rakuten, costco, daybuy (Costco warehouse), wanjiafu, watsons, cosmed, poya, senao, trplus, hola, feebee' },
      { key: 'sort', desc: '"price" (default) | "unit" (per 100 g / 100 ml / piece) | "relevance"' },
      { key: 'limit', desc: 'offers listed (default "20", max "60"); statistics cover every match' },
      { key: 'track', desc: '"true" = remember the lowest price between runs (a scheduled price watch); default "false"' },
    ],
  },
  {
    type: 'file_download',
    brief: "Download a file from an https URL to disk. Use to fetch an image or document; the path lands in {{file}}.",
    summary: 'Download a file from an https URL to disk (binary-safe) — a terminal sink with no outputKey. The saved path is exposed as {{file}} for a later bot/email/file_delete step. The extension is derived from the response Content-Type so a Telegram bot step routes images as photos. Programs, installers, runnable scripts, archives and disk images are refused (by name and by content): the step fails rather than save one.',
    fields: [
      { key: 'url', desc: 'the https:// URL to download; may embed {{variables}} (e.g. {{item.link}})', required: true },
      { key: 'filename', desc: 'optional name; blank auto-generates. Tokens {date}/{time}/{datetime}/{rand}. Extension auto-added from Content-Type when omitted.' },
      { key: 'folder', desc: 'destination folder; blank = Downloads/Yobi (files there are deleted after the time set in Settings — give an absolute folder to keep them), a relative path goes inside it' },
      { key: 'maxSizeMb', desc: 'abort if the download exceeds this many MB (default "100", "0" = no limit)' },
    ],
  },
  {
    type: 'random',
    brief: "Random whole numbers in an inclusive range, several at once, optionally unique: dice, lottery picks.",
    summary: "Generate random WHOLE numbers within an exact inclusive range (both min and max can occur) — for dice, lottery numbers, picking an item index, or jitter. The output shape depends on count: a single number is a bare value, several numbers are a JSON array you loop over (see OUTPUT).",
    fields: [
      { key: 'min', desc: 'the lowest value that may be produced (inclusive; may be negative); may embed {{variables}}', required: true },
      { key: 'max', desc: 'the highest value that may be produced (inclusive); may embed {{variables}}', required: true },
      { key: 'count', desc: 'how many numbers to produce (default "1")' },
      { key: 'unique', desc: '"true"|"false" — when producing several, forbid duplicates (lottery-style); if count exceeds the range size it is capped to the range size (default "false")' },
    ],
  },
  {
    type: 'line_send',
    brief: "Use to post into the user's own LINE chats as the user (a group or a friend), e.g. a daily summary to the family group.",
    summary: "Send a message from the user's own LINE account (LINE connector must be on) — no bot, no prefix: it reads as if the user typed it. For a reply from Yobi's bot use the bot step instead.",
    fields: [
      { key: 'account', desc: 'account to send as (label or email); "" = LINE for PC' },
      { key: 'to', desc: 'the chats, SEPARATED BY COMMAS: group or friend names as in LINE, or chat ids; at most 20. Written here only — never a {{variable}}', required: true },
      { key: 'message', desc: 'the text; may embed {{variables}}', required: true },
      { key: 'attachment', desc: 'optional, one per line: a file this run made (e.g. {{file}}) or an http(s) link (goes under the text)' },
      { key: 'emitFailFlag', desc: '"true"|"false" — on send failure set {{<outputKey>.isFailed}}=1 and continue instead of aborting the flow' },
    ],
  },
  {
    type: 'line_read',
    brief: 'Use to summarize or track a LINE group: reads your own LINE messages — one chat, several, or a keyword across all.',
    summary: 'Read the user\'s LINE messages on this computer (LINE connector must be on); nothing is sent or marked read. OLDEST first, one line per message ("HH:MM name: text") under a date header; attachments are placeholders. Each chat gets its own section and "limit"; a chat with nothing to show is left out. A chat name matching nothing, or several, ABORTS the run with the candidates. Typical shape: line_read -> stop -> llm -> bot.',
    fields: [
      { key: 'account', desc: 'account to read (label or email); "" = LINE for PC' },
      { key: 'chat', desc: 'the chats to read, SEPARATED BY COMMAS: group / open-chat / person names as in LINE, or chat ids; each is read into its own section. BLANK = search every chat as one combined list (what you want with "query")' },
      { key: 'limit', desc: 'most messages PER selected chat (default "200"); with "chat" blank, the total for the whole-account search' },
      { key: 'query', desc: 'optional keyword; keeps only messages containing it, in the text or attachment details (filename, link title)' },
      { key: 'range', desc: '"all" (default) | "today" | "yesterday" | "last7d" | "last30d" | "custom" — whole days on this computer\'s clock ("last7d" includes today). Prefer these over "custom" in a scheduled flow: fixed dates freeze it on the day it was written' },
      { key: 'since', desc: 'only with range="custom" — first day to include, "YYYY-MM-DD", inclusive; blank = no lower bound. An invalid date ABORTS the run rather than reading all of history' },
      { key: 'until', desc: 'only with range="custom" — last day to include, "YYYY-MM-DD", inclusive; blank = no upper bound' },
      { key: 'sinceLastRun', desc: '"true"|"false" — return ONLY what arrived since this step last ran, per chat, so a scheduled summary covers just the new messages. Nothing new gives {{<outputKey>}}="" so a following stop step halts the flow; the first run brings back the latest "limit" messages. Combines with "range". State is per step' },
    ],
  },
  {
    type: 'telegram_read',
    brief: 'Use for a daily or periodic summary of the Telegram groups your bot is in: reads what was said there.',
    summary: 'Read the Telegram group messages the user\'s bot heard. The bot keeps the last 3 days of every group it is allowed in, and only what it heard live: nothing from before it joined or while the app was closed, and only every message when it is a group admin or its privacy mode is off. {{<outputKey>}} = a plain-text transcript, OLDEST first, one line per message ("HH:MM name：text"; supergroups add "#<id>" after the time) under a date line; pictures and files appear as "[photo]" / "[file]". Several groups each get a "## <group name>" section; one group has no heading. A group with nothing in the window is left out, so "" means every selected group was quiet. Sub-vars {{<outputKey>.count/.dropped/.groupNames/.groupCount/.firstAt/.lastAt/.messageLinks}}. The transcript is trimmed to fit the AI provider\'s input limit by dropping the OLDEST messages, shared evenly between the groups. A group name that matches no group the bot knows ABORTS the run. Typical shape: telegram_read -> stop -> llm -> bot.',
    fields: [
      { key: 'chat', desc: 'the groups to read, SEPARATED BY COMMAS: group names as shown in Telegram, or chat ids (they start with "-"). Leave BLANK to read every group the bot kept messages from' },
      { key: 'range', desc: '"last24h" (default) | "today" | "yesterday" | "last3d" — the window to read, on this computer\'s clock. "last24h" suits a daily schedule at any hour; "yesterday" suits one that runs in the morning' },
    ],
  },
  {
    type: 'mcp',
    brief: "Use to read or update the user's own apps (Notion, GitHub…) on a schedule: calls one tool of a connector they set up.",
    summary: 'Call ONE tool of a connector (MCP server) the user has set up in Yobi, with arguments written into the step: no AI decides the call, so it repeats exactly on every run. The user picks the connector and the tool in the editor; write them only when the request names them, otherwise leave both blank for the user to pick. A tool that changes data never runs when a bot command started the flow, and one that deletes must be picked in the editor first.',
    fields: [
      { key: 'server', desc: 'the connector as named in Settings (e.g. "Notion"); "" = the user picks it' },
      { key: 'tool', desc: 'the exact tool id on that connector; "" when unknown = the user picks it' },
      { key: 'arguments', desc: 'the tool\'s arguments as ONE JSON object; may embed {{variables}}: inside a string a variable is text, standing alone ("limit": {{count}}) it is read as JSON (a number, a list)' },
      { key: 'access', desc: 'always "" — the editor fills it in when the user picks the tool' },
      { key: 'emitFailFlag', desc: '"true"|"false" — on failure set {{<outputKey>.isFailed}}=1 and continue instead of aborting' },
    ],
  },
  {
    type: 'on_change',
    brief: "For one-shot alerts or watching a page for edits: pass a value through only when it CHANGED since last run, with what changed if asked.",
    summary: "Edge trigger: remember what this step saw last run and pass the value through only when it CHANGED; the same value again yields \"\", so a following stop halts the run. This turns a repeating check into a one-shot alert: js returns \"hit\" or \"\" -> on_change -> stop -> bot, and falling back to \"\" re-arms it. With withDiff=\"true\" it also reports WHAT changed, for watching a whole page: browser -> on_change -> stop -> llm. State is per step (replacing the step resets it).",
    fields: [
      { key: 'value', desc: 'the value to watch; may embed {{variables}}: a "hit"/"" marker, a price, or a whole page', required: true },
      { key: 'withDiff', desc: '"true"|"false" — keep the last text too and expose what changed as sub-variables' },
    ],
  },
];

export const SKILL_OUTPUT: Record<SkillType, string> = {
  shell: '{{<outputKey>}} = the command stdout, trimmed (falls back to stderr when stdout is empty); no sub-variables.',
  run: '',
  js: '{{<outputKey>}} = your `return` value coerced to a string — objects/arrays are JSON-stringified (return an array to drive a following loop), numbers/booleans are stringified, and null/undefined/no-return give ""; no sub-variables.',
  browser: '{{<outputKey>}} = page text, joined with "---" for multiple URLs. .page1, .page2, ... = each URL\'s text in input order; failed positions stay empty. includeImage="true" on one URL adds .image (cover URL or ""). emitFailFlag="true" adds .isFailed="0"/"1"; failure clears the output instead of aborting.',
  browser_open: '{{<outputKey>}} = the page handle id (pass it to browser_js / browser_close); {{<outputKey>.title}} = page title; {{<outputKey>.url}} = current URL.',
  browser_js: '{{<outputKey>}} = the value you `return` (objects JSON-stringified; undefined/null/empty give ""). A screenshot() path comes back via {{<outputKey>}} only — browser_js does NOT set {{file}}. With emitFailFlag="true", {{<outputKey>.isFailed}} = "0"/"1".',
  browser_close: '',
  llm: '{{<outputKey>.text}} = answer text. .png/.webp/.pdf = files actually produced (unused = ""). .file = last export or "". {{<outputKey>}} = text, or last file (also {{file}}). Images too tall become PDF. useTools: .isPartial="1" if unfinished. emitFailFlag="true" adds .isFailed="0"/"1".',
  clipboard: '{{<outputKey>}} = the clipboard text when action="read"; "" when action="write".',
  delay: '',
  notify: '',
  capture: 'No {{<outputKey>}} — the captured image PATH is set as the magic {{file}}; reference {{file}} in a later bot/email_send/file_delete step.',
  share: '{{<outputKey>}} = the rendered file PATH (file formats) or the share URL (format "text"). {{<outputKey>.kind}} = "file"/"link" — branch on this. For a file the path is ALSO set as the magic {{file}} (reference it in a later bot/email_send/file_delete/llm-attachments step); for a link {{file}} is NOT set. Also: {{<outputKey>.path}} / {{<outputKey>.url}} / {{<outputKey>.deleteUrl}} (the empty one tells you which branch ran), {{<outputKey>.format}} = the format actually produced, {{<outputKey>.requested}} = the one asked for, {{<outputKey>.zipped}} = "0"/"1", {{<outputKey>.fellBack}} = "1" when an over-tall image was re-rendered as PDF instead, {{<outputKey>.expire}} / {{<outputKey>.burn}} for links, and {{<outputKey>.summary}} = a localized one-line description suitable for sending to the user as-is. With emitFailFlag="true", {{<outputKey>.isFailed}} = "0"/"1".',
  bot: '{{<outputKey>}} = the sent text (the editor hides it; rarely chained). With emitFailFlag="true", {{<outputKey>.isFailed}} = "0"/"1" and a send failure does not abort.',
  rss: '{{<outputKey>}} = a JSON array of NEW {title, link} ("[]" when nothing is new); loop over it and use {{item.title}} / {{item.link}}. Titles and links only — no article body.',
  stop: '',
  comment: '',
  scraper: '{{<outputKey>}} = a JSON array of {title, link} ("[]" if none); loop over it and use {{item.title}} / {{item.link}}.',
  research: '{{<outputKey>}} = the written, cited answer (prose with [n] markers — NOT a list, do not loop over it); {{<outputKey>.sources}} = a JSON array of the {title, link} pages that were read (loop over THIS to walk the sources, using {{item.title}} / {{item.link}}); {{<outputKey>.count}} = how many were read. With emitFailFlag="true", a failure sets {{<outputKey>}}="" and {{<outputKey>.isFailed}} = "0"/"1" instead of aborting the flow.',
  search: '{{<outputKey>}} = a JSON array of {title, link, snippet} ranked by relevance ("[]" when nothing matched or on an ordinary, logged failure; a fully blocked search fails the step); loop over it and use {{item.title}} / {{item.link}} / {{item.snippet}} (snippet = the result-page summary, may be "").',
  gmap_reviews: '{{<outputKey>}} = a JSON array of {author, rating, date, text, reply} sorted newest-first ("[]" when the place has no reviews OR the fetch failed — failures are logged and never abort the flow); {{<outputKey>.place}} = the place name; {{<outputKey>.rating}} = the place\'s overall Google star rating (e.g. "4.2"), {{<outputKey>.total}} = its total review count (e.g. "2953"), {{<outputKey>.distribution}} = the star breakdown "5★=… 4★=… … 1★=…", {{<outputKey>.positive}} = the positive share as a whole percent (4-5★ over total, e.g. "91"), {{<outputKey>.verdict}} = a Steam-style overall verdict label computed deterministically from the rating + count (e.g. "Very Positive" / "極度好評", localized), {{<outputKey>.tier}} = its tier number "0"–"9" (9 best, 0 = not enough reviews). These are read from the rendered place page (verdict derived from them) and are "" if it could not be read. Loop items: {{item.author}} / .rating / .date / .text / .reply.',
  line_send: '{{<outputKey>}} = the sent text (rarely chained). With emitFailFlag="true", {{<outputKey>.isFailed}} = "0"/"1" and a send failure does not abort.',
  line_read: '{{<outputKey>}} = the transcript text, one "## <chat name>" section per chat when several were picked and no heading at all when one was ("" when nothing matched, or when sinceLastRun found no new messages in ANY of them — follow with a stop step to halt the flow); {{<outputKey>.count}} = how many messages the transcript holds in total, {{<outputKey>.dropped}} = how many were cut to fit the provider input limit (oldest first; with sinceLastRun the newest wait for the next run; "0" when nothing was cut), {{<outputKey>.chatName}} = the names of the chats that had something to show, comma-separated ("" in a whole-account search), {{<outputKey>.chatCount}} = how many chats contributed, {{<outputKey>.firstAt}} / {{<outputKey>.lastAt}} = the timestamps the transcript spans, {{<outputKey>.isFirstRun}} = "1" when sinceLastRun had no memory yet. No failure flag: an unreadable chat or impossible date range aborts the run, so "" always means no messages.',
  telegram_read: '{{<outputKey>}} = the transcript text ("" when every group was quiet in the window — follow with a stop step to halt the flow); {{<outputKey>.count}} = how many messages it holds, {{<outputKey>.dropped}} = how many were cut to fit the provider input limit (oldest first; "0" when none), {{<outputKey>.groupNames}} = the groups that had something, comma-separated, {{<outputKey>.groupCount}} = how many, {{<outputKey>.firstAt}} / {{<outputKey>.lastAt}} = "YYYY-MM-DD HH:MM" of the first and last message shown, {{<outputKey>.messageLinks}} = "<group name>: <link prefix>" per supergroup (prefix + id = that message).',
  mcp: '{{<outputKey>}} = the tool\'s text result (a structured result as JSON text), cut at 30000 characters with a closing note; {{<outputKey>.truncated}} = "1" when cut, else "0". A tool error fails the step; with emitFailFlag="true", {{<outputKey>.isFailed}} = "0"/"1" and the flow goes on.',
  loop: 'Inside the block each iteration sets {{<loopVar>}} (the string item, or the item JSON for an object item) and {{<loopVar>.<field>}} for EVERY field of an object item (e.g. {{item.title}} / {{item.link}}); inside the block the loop step\'s own {{<outputKey>}}/{{<outputKey>.<field>}} are re-bound to the current item as well.',
  end_loop: '',
  if: '',
  end_if: '',
  break: '',
  continue: '',
  sysinfo: '{{<outputKey>}} = the selected fields as ONE string (key:value lines for format="text", or a JSON document for format="json"); each selected field is ALSO exposed individually as {{<outputKey>.<field>}} (e.g. {{<outputKey>.locale}}, {{<outputKey>.cpu}}, {{<outputKey>.publicIp}}). cpuUsage, gpuUsage, gpuTemp and battery are bare numbers; a live field that could not be read is "".',
  http: '{{<outputKey>}} = the raw response body text (returned for ANY status code; "" for an empty url); NO sub-variables — if the body is JSON, parse it in a following js step before referencing fields.',
  youtube: '{{<outputKey>}} = the transcript ("" if no captions); {{<outputKey>.title}} = video title; {{<outputKey>.transcript}} = the transcript again (alias of the main output); {{<outputKey>.isFailed}} = "0"/"1"; {{<outputKey>.image}} = the thumbnail URL (usable as a bot attachment; still set when only captions fail, "" when the URL is not a valid YouTube link).',
  youtube_info: '{{<outputKey>}} = a short readable description (title, channel, length, available qualities, and the notice when downloads are limited) to show the user; sub-vars {{<outputKey>.url}} (canonical link), .videoId, .title, .channel, .duration ("12:34"), .image (cover URL, usable as a bot photo attachment), .quality ("" / "summary" / "best" / "mp3" / "srt" / a number such as "720"), .download (the quality only when it asks for a download, else "" — a stop step on it ends the menu and summary branches), .buttons (for a bot step\'s buttons field: "summary", each quality, "MP3", subtitles; ones only saved to the computer marked), .available (comma-separated quality numbers), .downloadReady ("1" when downloads can run now, "0" when the tools are missing or paused), .notice (one localized sentence to append when something limits the menu, else ""). With emitFailFlag="true", {{<outputKey>.isFailed}} = "0"/"1".',
  youtube_download: '{{<outputKey>}} = the downloaded file PATH, also set as the magic {{file}}; sub-vars {{<outputKey>.title}}, .kind ("video", "audio" for the MP3, "subtitles" for the .srt — branch the bot step on it), .quality (what was downloaded), .sizeMb, .fileName (the saved file\'s name), .savedLocally ("1" when it was only saved, not handed to a bot step — e.g. over what the Telegram bot can send), .summary (one localized sentence for the user, e.g. that it was saved; the folder only for an admin in a private chat or someone at the computer).',
  sticker_store: '{{<outputKey>}} = the answer as text (the product\'s facts; after "zip" where the file is; after "sticker"/"emoji" the set\'s link); {{<outputKey>.site}} ("linesticker" or "kakaoemoticon") / {{<outputKey>.kind}} ("sticker", "emoji", "theme" or "emoticon" for Kakao) / {{<outputKey>.title}} / {{<outputKey>.author}} / {{<outputKey>.description}} / {{<outputKey>.price}} (as the shop shows it, "" if unknown) / {{<outputKey>.period}} (a theme\'s version line) / {{<outputKey>.count}} (how many stickers or emoji; "" for a theme) / {{<outputKey>.type}} (LINE: "static", "animation" or "popup"; "" for a theme and for Kakao) / {{<outputKey>.pick}} ("" for the menu, "zip", "telegram" or "emoji") / {{<outputKey>.file}} (the zip\'s PATH, "" otherwise) / {{<outputKey>.link}} (the Telegram set\'s link, "" otherwise) / {{<outputKey>.menuImage}} (the product\'s picture URL) / {{<outputKey>.summary}} (one line to send as text).',
  youtube_subs: '{{<outputKey>}} = a JSON array of {title, link, image} ("[]" if none); loop (e.g. loopVar "video") and use {{video.title}} / {{video.link}} / {{video.image}} (image = the thumbnail URL, usable as a bot attachment).',
  x_posts: '{{<outputKey>}} = a JSON array of NEW {title, link, author, name, date, text, image, replies, likes} ("[]" if none), newest first; loop (e.g. loopVar "post") and use {{post.link}} / {{post.text}} (the full post text) / {{post.author}} ("@handle") / {{post.name}} (display name) / {{post.date}} / {{post.image}} (first image, "" if none; usable as a bot attachment) / {{post.replies}} and {{post.likes}} (counts). title = the first line of the text.',
  x_trends: '{{<outputKey>}} = a JSON array of {title, link, context, volume, rank, posts} in X\'s order: title = the trend (phrase, #hashtag or name), link = the X search page for it, context = where or what it trends in ("" if X gives none), volume = X\'s count line such as "12.3K posts" ("" if none), rank = "1", "2", …, posts = the trend\'s top posts as {author, name, date, text, link, likes} ([] when none could be read); interpolate the whole array into one llm prompt.',
  x_thread: `{{<outputKey>}} = the post and its replies as text (author, time, text; only the post keeps its link); {{<outputKey>.text}} / .author / .name / .date / .link / .image = the post itself; {{<outputKey>.replyText}} = the replies only, same layout; {{<outputKey>.replies}} = a JSON array of {author, name, date, text, link, likes}; {{<outputKey>.shown}} = replies read, {{<outputKey>.replyCount}} = replies the post has; {{<outputKey>.platform}} = the site, one of ${POST_PLATFORM_VALUES}. An Instagram profile link reads the account instead: {{<outputKey>}} = its bio, latest posts and comments under the top ones, {{<outputKey>.subject}} = "account" (else "post"). With emitFailFlag="true", a failure sets {{<outputKey>}}="" and {{<outputKey>.isFailed}}="1" instead of aborting.`,
  x_media: '{{<outputKey>}} = the media, one per line ("" if none): file paths (telegram/local; also {{file}}) or https URLs (line); .count, .kind, .previews, .message (who + text + link), .caption (.message, or who + link when over Telegram\'s caption limit), .overflow (the full .message when .caption dropped it — send it first), .lead (or instead: who + the start of the text + link, for under the media) with .rest (the text left over, "" when none — send it after the media), .text, .author, .name, .date, .link, .prompt, .videoText, .savedLocally, .summary (where it was saved), .notice (a no-media sentence).',
  ptt_board: '{{<outputKey>}} = a JSON array of NEW {title, link, board, author, score, date} ("[]" if none), newest first; loop (e.g. loopVar "post") and use {{post.title}} / {{post.link}} / {{post.author}} (PTT id) / {{post.score}} (net score) / {{post.date}}. No article text.',
  power: '',
  restart_app: '',
  file_write: 'No {{<outputKey>}} — the written file PATH is set as the magic {{file}}; reference {{file}} in a later bot/email_send/file_delete step.',
  file_read: '{{<outputKey>}} = the file\'s text content ("" if the path is blank); no sub-variables.',
  file_list: '{{<outputKey>}} = a JSON array of {title, link} (title = file name, link = full path); loop over it and use {{item.title}} / {{item.link}}.',
  file_delete: '',
  file_download: 'No {{<outputKey>}} — the downloaded file PATH (extension derived from Content-Type) is set as the magic {{file}}; reference {{file}} in a later bot/email_send/file_delete step.',
  email_send: '',
  text: '{{<outputKey>}} = the interpolated text string (no sub-variables); delivered as a plain text message when fed to a bot step.',
  translate: '{{<outputKey>}} = the translated plain text, with line breaks preserved; no JSON wrapper. With emitFailFlag="true", .isFailed="0" on success; a failure returns "" and .isFailed="1". Never returns a partial translation.',
  stock: '{{<outputKey>}} = a JSON quote object; a SINGLE symbol also exposes {{<outputKey>.symbol/.name/.currency/.price/.open/.high/.low/.volume/.previousClose/.change/.changePct/.marketTime/.session/.isFailed}} (some may be ""; .marketTime = exchange-local time with UTC offset; .session = "open" (price is intraday, NOT a close) / "closed" / ""); MULTIPLE symbols give a JSON array (a failed symbol appears as {symbol, isFailed} only; no sub-vars) — loop and use {{item.symbol}} / {{item.price}}. With period/date each quote adds history {source,from,to,timezone,points,values,start,end,change,changePct,high,low,volume,at,series} and one symbol adds .startClose/.endClose/.periodChangePct/.dateClose.',
  forex: '{{<outputKey>}} = a JSON object {base,target,rate,amount,converted,asOf,session,previousClose,changePct} plus sub-vars {{<outputKey>.rate/.converted/.amount/.base/.target/.asOf/.session/.previousClose/.changePct/.isFailed}} (.asOf = quote time with UTC offset; .session = "open"/"closed", "" when unknown; .previousClose/.changePct are the prior session close and the move against it, and are "" when only the daily fallback source was reachable; .isFailed="1" on an unknown currency). With period/date it adds history (same shape as stock\'s, no volume) and .startClose/.endClose/.periodChangePct/.dateClose.',
  on_change: '{{<outputKey>}} = the value you passed in when it differs from the previous run (or on the first run), otherwise "". Only with withDiff="true": {{<outputKey>.diff}} = the changed lines ("- old", "+ new", "@@" between far-apart changes; "" on the first run), .added/.removed = line counts, .isFirstRun = "1"/"0", .hasDiff = "0" when no earlier text could be compared, .truncated = "1" when .diff was cut, .previous = the earlier text, .previousAt/.checkedAt = "YYYY-MM-DD HH:MM".',
  weather: 'Blank date and hours: {{<outputKey>}} = a JSON object {location,temp,feelsLike,condition,humidity,windSpeed,unit,isDay,high,low,rainChance}; the same fields plus .isFailed are also sub-vars {{<outputKey>.temp}} etc. (rainChance = the day\'s MAX precipitation %, not per period; .isFailed="1" on an unknown place). With date/hours: {location,source,timezone,from,to,hours,units,dayCols,days,step,hourCols,hourly,codes} (days rows follow dayCols; hourly maps each date to rows following hourCols) plus sub-vars .location/.timezone/.from/.to/.unit/.high/.low/.rainChance/.condition/.precipitation (first day, within hours)/.isFailed.',
  air_quality: '{{<outputKey>}} = a JSON object {location,station,aqi,level,status,statusLocal,pollutant,pm2_5,pm10,ozone,no2,so2,co,gasUnits,europeanAqi,source,observedAt} plus sub-vars {{<outputKey>.aqi/.level/.status/.statusLocal/.pollutant/.pm2_5/.pm10/.station/.location/.europeanAqi/.source/.observedAt/.isFailed}}. .level is 1-6 (1 Good … 6 Hazardous, 0 = no reading) — compare it numerically rather than matching .status text. .status is always English; .statusLocal is the same band in the app language. .station and .pollutant are filled only by the Taiwan source (blank elsewhere). Gas values are NOT sub-vars because their unit differs by source (see gasUnits). Never throws — .isFailed="1" on an unknown place.',
  mail_fetch: '{{<outputKey>}} = a JSON array of {id, from, subject, date, body, attachments}, newest first ("[]" when nothing matched); date is local "YYYY-MM-DDTHH:MM:SS+08:00"; body only when withBody is on; attachments = their names, comma-separated, or absent. {{<outputKey>.text}} = the messages as blocks of "From: / Subject: / Date:" then the body, separated by "---" ("" when none), {{<outputKey>.count}} = how many.',
  calendar: '{{<outputKey>}} = a JSON array of {title, link, start, end, allDay, location, calendar} sorted by start ("[]" when nothing is scheduled); start/end are local "YYYY-MM-DD HH:MM", or "YYYY-MM-DD" for an all-day event (end = its last day); allDay = "1"/"0"; link = the event\'s URL or "". {{<outputKey>.text}} = one line per event ("09:00–10:00 Title @ Place"; "" when none), {{<outputKey>.count}} = how many, {{<outputKey>.calendar}} = the calendar\'s name (comma-separated names when several were read), {{<outputKey>.from}} / {{<outputKey>.to}} = the first and last day read.',
  almanac: 'One day: {{<outputKey>}} = a JSON object {date,weekday,lunar,lunarYear,zodiac,monthPillar,dayPillar,dayType,dutyGod,yi,ji,goodHours,clash,evilDirection,officer,mansion,joyGod,wealthGod,nayin,luckyGods,unluckyGods,pengzu,fetusGod,solarTerm,solarTermDay,festival} (lists are arrays; lunar like "九月十三"), plus hour {time,name,pillar,luck,dutyGod,yi,ji,eightChar} with a time. Several days: a JSON array of {date,weekday,lunar,dayType,dutyGod,yi,ji,clash,solarTerm,solarTermDay,festival}; with a filter only the matching days as {date,weekday,lunar,dayType,clash,festival} ("[]" if none). {{<outputKey>.text}} = ready lines for a message or llm prompt; .date, .lunar (first day), .count; one day also .yi, .ji ("、"-joined), .dayType, .eightChar.',
  app_store: '{{<outputKey>}} = a check-this-app note when the found name differs from the query, the app card (name, developer, price, in-app purchases, rating), the link, the store facts, the start of the description and any other matches; {{<outputKey>.text}} = the card only; .store ("appstore"/"googleplay"), .name, .developer, .price, .inAppPurchases ("1"/"0"), .purchases (App Store: one "- name：price" per line; Google Play: the price range), .version / .whatsNew (latest version and its notes), .storefront, .link, .icon, .matched ("1"/"0": the name holds the query, or a link was given), .matches (JSON array of other {name, developer, link}).',
  tw_invoice: 'No numbers: {{<outputKey>}} = a JSON object {period,label,months,drawnAt,claimFrom,claimUntil,claimable,special,grand,first,extraSixth,link} (an array of them for "all"). With numbers: {checked,results:[{number,partial,matches:[{period,label,status,prize,name,amount,matched,atLeast,claimUntil,claimable}]}],notes} — status "won", or "maybe" for a last-3 that only the full number can settle; matches [] = no prize. {{<outputKey>.text}} = ready lines for a message (the winning numbers, or one line per number). Sub-vars .period (e.g. "11507"), .label, .drawnAt, .claimUntil, .special, .grand, .first ("、"-joined), .won ("1"/"0"), .count (winning numbers; periods when listing), .newThisMonth (the latest period when it was drawn this calendar month, else "" — gate a monthly schedule with on_change on it).',
  price_search: '{{<outputKey>}} = a JSON object {query,checkedAt,stats:{count,lowest,highest,average,median},bands,unitStats,stores:[{store,status,count,lowest}],offers:[{store,title,price,listPrice,inStock,per,unitPrice,url}],notes} — pass it whole to an llm step. {{<outputKey>.text}} = message-ready lines (price｜shop｜title, the 10 cheapest, no links: .lowestUrl links the lowest offer, the rest are in offers[].url). Sub-vars .count, .lowest, .highest, .average, .median, .lowestStore, .lowestTitle, .lowestUrl, .unit, .unitLowest, .unitAverage, .checkedAt, .failedStores, .query, .typed (the name as typed, when a typo was corrected). With track="true": .news ("first" on the first run, "drop" when the lowest fell since the last run, else "": a stop on it notifies only then), .dropped ("1"/"0"), .previousLowest, .change, .isRecordLow, .recordLow, .recordLowAt, .isFirstRun. Fails only when no shop could be read.',
  random: 'count="1" (or blank): {{<outputKey>}} = a single whole number as a string (e.g. "42") — embed it directly. count>1: {{<outputKey>}} = a JSON array of whole numbers (e.g. [42,7,91]) — loop over it and use {{item}} (a plain value, NOT {{item.field}}). No sub-variables.',
};
