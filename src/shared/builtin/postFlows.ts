import type { FlowDefinition, SkillType } from '../types';
import type { PostIds } from '../linkSites/ids';
import { MP3_LABEL } from '../ytdl';
import { pushesAnalyzePrompt, xAccountAnalyzePrompt, xAnalyzePrompt } from './prompts';
import { BOT_MODEL, CHAT_MODEL, END_IF, REPLY, chatFlowOf, flowOf, llmStep, stepsOf, type StepSpec } from './steps';

export function postForwardFlow(ids: PostIds, name: string, analyzeLabel: string): FlowDefinition {
  const media = { ...REPLY, attachment: '{{xm}}', preview: '{{xm.previews}}', replaceTrigger: 'true' };
  const closing = { buttons: `${analyzeLabel} | {{xm.analyze}}\n${MP3_LABEL} | {{xm.mp3}}\n{{xm.buttons}}`, buttonImages: '{{xm.buttonImages}}' };
  return flowOf(ids.forward, name, ids.cmdForward, stepsOf(ids.forward, [
    ['x_media', { input: '{{input}}', destination: 'auto', folder: '', reader: '' }, 'xm'],
    ['if', { left: '{{xm.rest}}', operator: 'is_false', right: '' }],
    ['bot', { ...media, ...closing, message: '{{xm.caption}}' }, 'bot_media'],
    END_IF,
    ['if', { left: '{{xm.rest}}', operator: 'is_true', right: '' }],
    ['bot', { ...media, message: '{{xm.lead}}' }, 'bot_lead'],
    ['if', { left: '{{bot_lead.isFailed}}', operator: 'equals', right: '1' }],
    ['bot', { ...REPLY, ...closing, message: '{{xm.overflow}}', replaceTrigger: 'true' }, 'bot_text'],
    END_IF,
    ['if', { left: '{{bot_lead.isFailed}}', operator: 'not_equals', right: '1' }],
    ['bot', { ...REPLY, ...closing, message: '{{xm.rest}}' }, 'bot_rest'],
    END_IF,
    END_IF,
  ]));
}

export function postViewFlow(ids: PostIds, name: string): FlowDefinition {
  return chatFlowOf(ids.desktopPost, name, stepsOf(ids.desktopPost, [
    ['x_media', { input: '{{input}}', destination: 'preview', folder: '', reader: '' }, 'xm'],
  ]));
}

export function postSaveFlow(ids: PostIds, name: string): FlowDefinition {
  return chatFlowOf(ids.desktopSave, name, stepsOf(ids.desktopSave, [
    ['x_media', { input: '{{input}}', destination: 'local', folder: '', reader: '' }, 'xm'],
    ['text', { text: '{{xm.summary}}{{xm.notice}}' }, 'saved'],
  ]));
}

const AUDIO_STEP = { input: '{{input}}', folder: '', reader: '', audio: 'mp3' };

export function postAudioFlow(ids: PostIds, name: string): FlowDefinition {
  return flowOf(ids.audio, name, ids.cmdAudio, stepsOf(ids.audio, [
    ['x_media', { ...AUDIO_STEP, destination: 'auto' }, 'xm'],
    ['if', { left: '{{xm.savedLocally}}', operator: 'equals', right: '1' }],
    ['bot', { ...REPLY, message: '{{xm.summary}}' }, 'bot_saved'],
    END_IF,
    ['if', { left: '{{xm.savedLocally}}', operator: 'not_equals', right: '1' }],
    ['bot', { ...REPLY, message: '{{xm.caption}}', attachment: '{{xm}}', attachmentType: 'audio' }, 'bot_audio'],
    END_IF,
  ]));
}

export function postAudioChatFlow(ids: PostIds, name: string): FlowDefinition {
  return chatFlowOf(ids.desktopAudio, name, stepsOf(ids.desktopAudio, [
    ['x_media', { ...AUDIO_STEP, destination: 'local' }, 'xm'],
    ['text', { text: '{{xm.summary}}' }, 'saved'],
  ]));
}

export type ReplyStyle = 'replies' | 'pushes';

const PUSHES_READ_MAX = '1000';

export const DEFAULT_ANALYSIS_REPLIES = 40;

function threadStep(style: ReplyStyle, maxReplies = DEFAULT_ANALYSIS_REPLIES): [SkillType, Record<string, string>, string] {
  return ['x_thread', { url: '{{input}}', maxReplies: style === 'pushes' ? PUSHES_READ_MAX : String(maxReplies), emitFailFlag: 'false' }, 'xt'];
}

function analysisSteps(locale: string, model: string, style: ReplyStyle, once = false): StepSpec[] {
  if (style === 'pushes') return [llmStep(pushesAnalyzePrompt(locale), model, undefined, once)];
  return [
    ['if', { left: '{{xt.subject}}', operator: 'equals', right: 'account' }],
    llmStep(xAccountAnalyzePrompt(locale), model, undefined, once),
    END_IF,
    ['if', { left: '{{xt.subject}}', operator: 'not_equals', right: 'account' }],
    llmStep(xAnalyzePrompt(locale), model, '{{xt.photos}}', once),
    END_IF,
  ];
}

export function postAnalyzeFlow(ids: PostIds, name: string, locale: string, style: ReplyStyle = 'replies', maxReplies?: number): FlowDefinition {
  return flowOf(ids.analyze, name, ids.cmdAnalyze, stepsOf(ids.analyze, [
    threadStep(style, maxReplies),
    ...analysisSteps(locale, BOT_MODEL, style, true),
    ['bot', { ...REPLY, message: '{{llm_1}}' }, 'bot_analysis'],
  ]));
}

export function postAnalyzeChatFlow(ids: PostIds, name: string, locale: string, style: ReplyStyle = 'replies', maxReplies?: number): FlowDefinition {
  return chatFlowOf(ids.desktopAnalyze, name, stepsOf(ids.desktopAnalyze, [
    threadStep(style, maxReplies),
    ...analysisSteps(locale, CHAT_MODEL, style),
  ]));
}
