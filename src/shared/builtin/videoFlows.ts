import type { FlowDefinition } from '../types';
import type { VideoIds } from '../linkSites/ids';
import { BOT_MODEL, CHAT_MODEL, END_IF, REPLY, chatFlowOf, flowOf, llmStep, stepsOf } from './steps';
import type { StepSpec as Step } from './steps';

export const VIEWER_WORDS_SLOT = '{{yt_1.note}}';

function summarySteps(summaryPrompt: string, provider: string, once: boolean): Step[] {
  const [type, config, key] = llmStep(`${summaryPrompt}${VIEWER_WORDS_SLOT}`, provider, undefined, once);
  return [
    ['youtube', { url: '{{info.url}}', requireTranscript: 'true', viewerWords: 'true' }, 'yt_1'],
    [type, { ...config, material: '{{yt_1.transcript}}' }, key],
  ];
}

function summaryBranch(summaryPrompt: string | null, provider: string, reply: Step[] = []): Step[] {
  if (summaryPrompt === null) return [];
  return [
    ['if', { left: '{{info.quality}}', operator: 'equals', right: 'summary' }],
    ...summarySteps(summaryPrompt, provider, reply.length > 0),
    ...reply,
    END_IF,
  ];
}

export function videoMenuChatFlow(ids: VideoIds, name: string, summaryPrompt: string | null): FlowDefinition {
  return chatFlowOf(ids.desktopMenu, name, stepsOf(ids.desktopMenu, [
    ['youtube_info', { input: '{{input}}', destination: 'local', cover: 'true', emitFailFlag: 'false' }, 'info'],
    ['stop', { value: '{{info.pick}}' }],
    ...summaryBranch(summaryPrompt, CHAT_MODEL),
    ['stop', { value: '{{info.download}}' }],
    ['youtube_download', { url: '{{info.url}}', quality: '{{info.quality}}', destination: 'local', folder: '' }, 'dl'],
  ]));
}

export function videoMenuFlow(ids: VideoIds, name: string, summaryPrompt: string | null): FlowDefinition {
  return flowOf(ids.menu, name, ids.cmdMenu, stepsOf(ids.menu, [
    ['youtube_info', { input: '{{input}}', destination: 'auto', emitFailFlag: 'false', progress: 'brief' }, 'info'],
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
      replaceTrigger: '{{info.replaceLink}}', replaceText: '{{info.replaceList}}',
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
