import type { FlowDefinition, SkillInstance, SkillType } from '../types';
import { DEFAULT_SKILL_CONFIG } from '../flowSkillSpecs';

export type StepSpec = [SkillType, Record<string, string>, string?];

export function stepsOf(flowId: string, list: StepSpec[]): SkillInstance[] {
  return list.map(([type, config, outputKey = ''], index) => ({ id: `${flowId}-${index + 1}`, type, label: '', config, outputKey }));
}

export const REPLY = { chatId: '{{bot.triggerChatId}}', attachment: '', attachmentType: 'auto', preview: '', emitFailFlag: 'true' };
export const END_IF: [SkillType, Record<string, string>] = ['end_if', {}];

export function flowOf(id: string, name: string, command: string, steps: SkillInstance[]): FlowDefinition {
  return {
    id,
    name,
    description: '',
    enabled: true,
    trigger: { type: 'bot', botCommand: command, botInputVariable: 'input' },
    steps,
    createdAt: '',
    updatedAt: '',
  };
}

export function chatFlowOf(id: string, name: string, steps: SkillInstance[]): FlowDefinition {
  const flow = flowOf(id, name, '', steps);
  return { ...flow, trigger: { type: 'chat', chatCommand: id, chatInputVariable: 'input' } };
}

export const BOT_MODEL_VARIABLE = 'bot.modelUrl';

export const TRIGGER_IS_INPUT_VARIABLE = 'bot.triggerIsInput';
export const TRIGGER_IS_VIDEO_VARIABLE = 'bot.triggerIsVideo';
export const TRIGGER_IS_TEXT_VARIABLE = 'bot.triggerIsText';
export const BOT_MODEL = `{{${BOT_MODEL_VARIABLE}}}`;

export const CHAT_MODEL_VARIABLE = 'chat.modelUrl';
export const CHAT_MODEL = `{{${CHAT_MODEL_VARIABLE}}}`;

export function llmStep(prompt: string, provider: string, imageUrls?: string, once = false): [SkillType, Record<string, string>, string] {
  return ['llm', {
    ...DEFAULT_SKILL_CONFIG.llm, prompt, provider, progress: 'analyzing',
    ...(imageUrls ? { imageUrls } : {}),
    ...(once ? { answerCache: 'true' } : {}),
  }, 'llm_1'];
}
