import type { FlowDefinition } from '../types';
import type { VideoIds } from '../linkSites/ids';
import { BOT_MODEL, CHAT_MODEL, END_IF, REPLY, chatFlowOf, flowOf, llmStep, stepsOf } from './steps';
import type { StepSpec as Step } from './steps';

/**
 * The transcript and the summary of it, by the prompt `youtubeSummaryPrompt` built, on
 * `provider`. The transcript step reads any video row's link through its site, and with no words
 * to sum up it ends the run with "no captions" (`requireTranscript`) rather than summarizing
 * nothing.
 */
function summarySteps(summaryPrompt: string, provider: string, once: boolean): Step[] {
  const [type, config, key] = llmStep(summaryPrompt, provider, undefined, once);
  // `material` (a built-in field only) names the long text inside the prompt: over a web
  // provider's input it is attached as a file, or cut by itself, never the instructions after it.
  return [['youtube', { url: '{{info.url}}', requireTranscript: 'true' }, 'yt_1'], [type, { ...config, material: '{{yt_1.transcript}}' }, key]];
}

/**
 * The "summary" branch, for a site whose menu has it (`summaryPrompt` given); nothing otherwise.
 * In a bot chat (a `reply` to send) the same summary is asked of the model once (`llmStep`'s `once`).
 */
function summaryBranch(summaryPrompt: string | null, provider: string, reply: Step[] = []): Step[] {
  if (summaryPrompt === null) return [];
  return [
    ['if', { left: '{{info.quality}}', operator: 'equals', right: 'summary' }],
    ...summarySteps(summaryPrompt, provider, reply.length > 0),
    ...reply,
    END_IF,
  ];
}

/**
 * The desktop chat's video menu, the bot one's twin, answered in the conversation: the cover, the
 * title and every button at once — "analyze" (null `summaryPrompt`: no summary), a button per
 * quality, the MP3 and the subtitles. A quality, the MP3 or the subtitles save a file in the
 * downloads folder (shown under the answer); "analyze" is the bot chat's summary, on the chat's model.
 */
export function videoMenuChatFlow(ids: VideoIds, name: string, summaryPrompt: string | null): FlowDefinition {
  return chatFlowOf(ids.desktopMenu, name, stepsOf(ids.desktopMenu, [
    ['youtube_info', { input: '{{input}}', destination: 'local', cover: 'true', emitFailFlag: 'false' }, 'info'],
    ['stop', { value: '{{info.pick}}' }],
    ...summaryBranch(summaryPrompt, CHAT_MODEL),
    ['stop', { value: '{{info.download}}' }],
    ['youtube_download', { url: '{{info.url}}', quality: '{{info.quality}}', destination: 'local', folder: '' }, 'dl'],
  ]));
}

/**
 * A link alone: the cover, the title, the sizes and every button at once — "analyze" (null
 * `summaryPrompt`: no summary), one per quality, the MP3 and the subtitles. With the preview grant
 * on Telegram, a short video first comes as itself at a low quality (`info.preview`), the same
 * buttons under it; a preview that cannot be sent leaves the menu in its place. A button runs
 * this again with the link and its choice ("download", on a menu sent before, gets the download
 * menu): the summary, or the download sent back — a video to play, an MP3 to the music player,
 * the .srt as a document — (or, too large for a bot or on LINE, saved on this computer and said so).
 * A quality pressed on the preview puts its video in the preview's place on Telegram, with the
 * analysis, MP3 and subtitles buttons under it.
 */
export function videoMenuFlow(ids: VideoIds, name: string, summaryPrompt: string | null): FlowDefinition {
  return flowOf(ids.menu, name, ids.cmdMenu, stepsOf(ids.menu, [
    // A slow read says "working" once, never which site it reads.
    ['youtube_info', { input: '{{input}}', destination: 'auto', emitFailFlag: 'false', progress: 'brief' }, 'info'],
    // A preview comes only with a menu, so `info.pick` is empty there: both stops end the run.
    // It is downloaded in the background — "preparing the preview" until the video itself, nothing
    // in between — and the answer to a link pasted alone takes that message's place, the link in
    // its caption.
    ['if', { left: '{{info.preview}}', operator: 'is_true', right: '' }],
    ['youtube_download', { url: '{{info.url}}', quality: '{{info.preview}}', destination: 'auto', folder: '', emitFailFlag: 'true', progress: 'preview' }, 'preview_dl'],
    ['if', { left: '{{preview_dl.savedLocally}}', operator: 'equals', right: '0' }],
    ['bot', {
      ...REPLY, message: '{{info.previewCaption}}', attachment: '{{preview_dl}}', attachmentType: 'video', buttons: '{{info.buttons}}', buttonLinks: '{{info.buttonLinks}}',
      replaceTrigger: '{{info.replaceLink}}',
    }, 'bot_preview'],
    ['if', { left: '{{bot_preview.isFailed}}', operator: 'equals', right: '0' }],
    ['stop', { value: '{{info.pick}}' }],
    END_IF,
    END_IF,
    END_IF,
    ['if', { left: '{{info.pick}}', operator: 'is_empty', right: '' }],
    ['bot', {
      ...REPLY, message: '{{info.botText}}', attachment: '{{info.menuImage}}', attachmentType: 'photo', buttons: '{{info.buttons}}', buttonLinks: '{{info.buttonLinks}}',
      replaceTrigger: '{{info.replaceLink}}',
    }, 'bot_menu'],
    ['stop', { value: '{{info.pick}}' }],
    END_IF,
    ...summaryBranch(summaryPrompt, BOT_MODEL, [['bot', { ...REPLY, message: '{{llm_1}}' }, 'bot_summary']]),
    ['stop', { value: '{{info.download}}' }],
    ['youtube_download', { url: '{{info.url}}', quality: '{{info.quality}}', destination: 'auto', folder: '' }, 'dl'],
    ['if', { left: '{{dl.savedLocally}}', operator: 'equals', right: '1' }],
    ['bot', { ...REPLY, message: '{{dl.summary}}' }, 'bot_saved'],
    END_IF,
    ['if', { left: '{{dl.savedLocally}}', operator: 'not_equals', right: '1' }],
    ['if', { left: '{{dl.kind}}', operator: 'equals', right: 'video' }],
    // Picked under a preview on Telegram, the video takes the preview's place (`replaceVideo`),
    // the buttons left under it; anywhere else it is a message of its own.
    ['bot', {
      ...REPLY, message: '{{dl.caption}}', attachment: '{{dl}}', attachmentType: 'video', buttons: '{{info.pickButtons}}', replaceVideo: 'true',
    }, 'bot_video'],
    END_IF,
    ['if', { left: '{{dl.kind}}', operator: 'equals', right: 'audio' }],
    ['bot', { ...REPLY, message: '{{dl.title}}', attachment: '{{dl}}', attachmentType: 'audio' }, 'bot_audio'],
    END_IF,
    ['if', { left: '{{dl.kind}}', operator: 'equals', right: 'subtitles' }],
    ['bot', { ...REPLY, message: '{{dl.summary}}', attachment: '{{dl}}', attachmentType: 'document' }, 'bot_subtitles'],
    END_IF,
    END_IF,
  ]));
}
