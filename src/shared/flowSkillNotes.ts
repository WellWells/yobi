import type { SkillType } from './flowSkillSpecs';

export const NOTE_MAX_CHARS = 600;

export const SKILL_NOTES: Partial<Record<SkillType, string>> = {
  browser: 'Inside a loop ALWAYS set emitFailFlag="true". One dead link otherwise aborts the whole run, and a list step that already marked its items as seen will never hand them back — the batch is lost for good. Follow it with an if on {{<outputKey>.isFailed}} + continue to skip that item. The output is the WHOLE page body including navigation chrome, so tell a following llm step what part matters.',

  llm: 'Inside a loop set emitFailFlag="true" — one provider hiccup otherwise strands the whole batch. Put the data in the prompt by interpolation ({{browser_1}}), never ask the model to "fetch" or "open" anything: it has no tools unless useTools="true". Leave provider blank unless the flow genuinely needs a specific one.',

  bot: 'Inside a loop set emitFailFlag="true": a transient send error otherwise kills the run after the list was already consumed. Telegram caps a photo caption at 1024 chars and a text message at 4096; LINE has no upload API, so only a public https .jpg/.png URL arrives as an image and text is cut at 5000. Attach the latest {{file}}, a specific {{share_1.path}}, or {{llm_1.file}}; put {{llm_1.text}} in message.',

  line_send: 'Posts AS THE USER: everyone in the chat sees the user saying it, with no "[Yobi]" mark, so pick it only when the user wants to post as themselves; a reply from Yobi is the bot step. "to" holds fixed chat names exactly as LINE shows them (or chat ids): a {{variable}} there makes every run fail. Inside a loop set emitFailFlag="true".',

  rss: 'Returns titles and links ONLY, deliberately. Do not try to summarize the array in one llm step: N articles in one prompt hits the input cap, N summaries in one message hits the messenger cap, and one failure loses the whole batch that the seen-cache has already marked as read. The correct shape is rss → stop → loop → browser → llm → bot → end_loop, one article at a time.',

  scraper: 'itemSelector, titleSelector and linkSelector must describe ONE repeating row: the title and link selectors are resolved INSIDE each itemSelector match. Picking them from two unrelated parts of the page makes them hit different element sets and pairs the wrong title with the wrong link. Leave linkSelector blank when the row itself is the anchor — that is the normal case for card lists.',

  search: 'Stateless: the same query returns the same results every run, with no cross-run de-duplication. For "tell me when something NEW appears" use rss or scraper instead — search will re-report the same hits forever. Nothing found returns "[]" (add a stop step if that should end the run); a search that was blocked or got no answer fails the run instead, so it never reads as nothing new.',

  research: 'The main output is prose, not a list — never loop over it. To walk the pages it read, loop over {{<outputKey>.sources}} instead. One call per distinct sub-question beats one broad call: it plans and reads on its own, so two focused questions cover a topic better than one vague one.',

  http: 'The output is the raw response body as text with no sub-variables, for ANY status code. If the body is JSON, parse it in a following js step and return just the field you need — referencing {{<outputKey>.something}} does not work here.',

  js: 'Earlier step outputs are in scope as BARE identifiers named by their outputKey (rss_1, llm_1) — not as {{rss_1}}. Parse a JSON array output with JSON.parse before using it. Return an array to drive a following loop; return "" to let a following stop step halt the run.',

  browser_js: 'Requires a page handle from an earlier browser_open — set page to that step\'s {{outputKey}}. The code runs in the page, so no Node APIs. A {{variable}} in the code is filled in as a JavaScript value before it runs (inside quotes it is that text, escaped), so write fill(\'#q\', \'{{input}}\'), never build code from it. End with `return value`. A screenshot() path comes back through this step\'s own output; it does NOT set {{file}}.',

  loop: 'An OBJECT item exposes every field as {{<loopVar>.<field>}} (e.g. {{item.title}}, {{item.link}}); a STRING item is just {{<loopVar>}}. Match this to the OUTPUT shape of the step feeding it. Every step inside the loop that can fail — browser, llm, bot, research — needs emitFailFlag="true", or one bad item ends the whole run.',

  stop: 'Its meaning depends on where it sits: at the top level an empty value stops the entire flow, inside a loop it only skips the current item and moves on. Put one right after rss / scraper / search / youtube_subs so a run with nothing new ends quietly instead of sending an empty message.',

  youtube: 'Captions fail often — private videos, no subtitles, a bad URL. Always branch on {{<outputKey>.isFailed}} with an if + continue before the summarizing step. {{<outputKey>.image}} is derived from the URL, so it is still usable as a bot attachment even when the transcript failed.',

  sysinfo: 'Low battery alert: fields="deviceBatteryList" → loop over {{<outputKey>.deviceBatteryList}} → on_change value={{item.state}} key={{item.name}} → stop on its output → if {{item.state}} equals low → bot: once per device as it becomes low. Limit on a number: if {{<outputKey>.gpuTemp}} greater_than 80. There is no CPU temperature.',

  on_change: 'For a threshold, feed it a small marker ("hit" or "") from a js step, then stop: the flow fires once when the condition starts holding, and "" re-arms it. To watch a page for edits, feed it the page text with withDiff="true" and give the llm step {{<outputKey>.diff}}, not the whole page. The first run passes the value through with .isFirstRun="1" and no diff: have the llm say tracking started rather than summarise. Replacing the step resets its memory.',

  gmap_reviews: 'The place-level fields ({{<outputKey>.rating}}, .total, .distribution, .verdict) are read from the rendered place page and are "" if it could not be read — they are NOT present in the individual reviews. Feed the whole array plus those fields into one llm step for analysis; looping over hundreds of reviews one at a time is almost never what is wanted.',

  file_write: 'A terminal action with no outputKey. The path it wrote is available to LATER steps as the magic {{file}} — that is what a following bot, email_send or file_delete step must reference. The same is true of capture, file_download, share, and an llm step with exportFormat set; {{file}} always points at the most recent one.',

  capture: 'A terminal action with no outputKey — the image path is available to later steps as the magic {{file}}. To send the screenshot, put a bot step after it referencing {{file}}, then a file_delete on {{file}} to clean up.',

  file_download: 'A terminal action with no outputKey — the saved path is the magic {{file}}. The extension comes from the response Content-Type, which is what lets a following bot step route an image as a photo rather than a document.',

  share: 'Convert existing text, without AI. For exports chosen AFTER an answer, branch then share content={{llm_1.text}}. For fixed formats, llm exportFormat="png,pdf" creates both directly. Each share .path stays available; {{file}} is only the latest file. Format "text" creates a share URL in .url and does not set {{file}}. Branch on .kind if the format can vary.',

  file_list: 'Returns {title, link} where title is the file name and link is the full path — loop over it and pass {{item.link}} to file_read or file_delete. Non-recursive and files only, so subfolders are not walked.',

  youtube_subs: 'Returns {title, link, image} per video, so the loop body uses {{<loopVar>.link}} for a youtube step and {{<loopVar>.image}} as a bot attachment. A newly added channel is seeded with only its latest video, so adding one never floods the first run.',

  x_posts: 'The items already hold the full post text in {{<loopVar>.text}} — use a browser step on {{<loopVar>.link}} and you get an X sign-in wall instead. Only add an x_thread step when the replies matter. Signed out, each account shows only its newest few posts, so a busy account polled hourly loses posts.',

  x_trends: 'Signed out it fails rather than returning "[]": X shows trends only to a signed-in account. The trends follow the region set in that X account, not the app language. One llm step over the whole array makes the digest — the posts are already in it, so do not loop over the trends or open their links in a browser step (X shows a sign-in wall there). Tell the llm to say so when a trend has no posts, rather than guess what it is about.',

  x_media: 'A post without media still succeeds with "" output. Forward a bare link as is; add an llm step over .prompt, .text and .videoText only when .prompt is not empty.',

  x_thread: 'Inside a loop it needs emitFailFlag="true" (a deleted or protected post fails), followed by an if on {{<outputKey>.isFailed}} + continue. Signed out, X lists only about 3 top replies (Threads its first 10, Instagram 15, Facebook and TikTok up to 40; PTT pushes sampled), so {{<outputKey>.shown}} is usually far below {{<outputKey>.replyCount}} — never tell the user a post has no other replies.',

  weather: 'Keep a Taiwan county or township in Chinese ("板橋", "台中大安"); romanised, it can match a same-named place abroad. Name other places in English — "서울" returns nothing. An unknown place sets {{<outputKey>.isFailed}}="1" (branch on that); an unreadable or out-of-range date or hours fails the step. In a scheduled flow write "tomorrow" or "+N", never a fixed date: a fixed date drifts out of range and the step starts failing.',

  calendar: 'Hand an llm prompt {{<outputKey>.text}}, not the JSON array. Add a stop step on {{<outputKey>}} only when nothing should happen on a free day; a brief that should still go out says "no events" instead. A message before each event, sent once: every 10 minutes, range="soon" → stop → loop → on_change value="{{item.start}} {{item.title}} {{item.location}}" key="{{item.start}} {{item.title}}" → stop on its output → bot.',
  air_quality: 'Place names work as for weather: Taiwan in Chinese, elsewhere in English. Compare {{<outputKey>.level}} numerically (1 Good … 6 Hazardous, 0 = no reading) rather than matching the .status text, which is always English.',

  email_send: 'A pure sink with no outputKey. The mail account lives in Settings › Connectors › Mail (one account for every mail step), never in the flow config, so a flow using this is safe to export or share — but it does nothing until that account is filled in. attachments takes LOCAL PATHS ONLY, normally {{file}} from an earlier step; a URL there is rejected, so fetch it with file_download first and attach {{file}}.',

  shell: 'Runs with the user\'s full privileges and its output is whatever the command printed. Prefer a purpose-built skill when one exists (http for APIs, file_read for files) and keep shell for work that genuinely needs the system. A {{variable}} is one value handed to the command, never more command: it cannot be the program itself, and code for another program (python -c, powershell -Command, ssh) must not be built from one. On Windows, pick "powershell" when a value may hold quotes or several lines.',

  text: 'Its value is a plain string, so a bot step sends it as a text message, not a file. Use it to compose a message out of several earlier outputs in one place instead of repeating the same interpolation in every downstream step.',
};
