import type { AnswerVideoList } from '../../shared/types';
import type { BotBuiltinRunResult } from '../botBuiltinCommands';

export function videoListChoices(list: AnswerVideoList): Array<{ label: string; line: string; rowStart?: boolean }> {
  return list.buttons.map(({ label, input, rowStart }) => ({ label, line: input, ...(rowStart ? { rowStart } : {}) }));
}

export function answerBeforeList(result: BotBuiltinRunResult): BotBuiltinRunResult | null {
  const { videoList, ...answer } = result;
  if (!videoList || (!videoList.before && !answer.files?.length && !answer.documents?.length)) return null;
  return { ...answer, text: videoList.before };
}
