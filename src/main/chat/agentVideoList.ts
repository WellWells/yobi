import { YTDL_CHAT_FLOW_ID } from '../../shared/builtinFlows';
import type { TurnButton } from '../../shared/conversationDoc';
import type { AnswerVideoList } from '../../shared/types';
import { errorText } from '../../shared/errorText';
import { sendLog } from '../helpers';

const OPENING_LINE_MAX = 200;

export interface AgentVideoListOptions {
  buttons: boolean;
  withFiles: boolean;
  signal?: AbortSignal;
}

function joined(...parts: string[]): string {
  return parts.filter(Boolean).join('\n\n');
}

export async function agentVideoList(link: string, answer: string, options: AgentVideoListOptions): Promise<AnswerVideoList | null> {
  try {
    const [{ readYoutubeList, youtubeListButtons, youtubeListText }, { youtubeService }] = await Promise.all([
      import('../flow/skills/youtubeSearchMenu'), import('../youtube/youtubeSource'),
    ]);
    const list = await readYoutubeList(youtubeService(), link, options.signal);
    if (!list) return null;
    const { search, found } = list;
    const opens = !options.withFiles && answer.length <= OPENING_LINE_MAX && !answer.includes('\n');
    const opening = opens ? answer : '';
    return {
      before: opens ? '' : answer,
      text: joined(opening, youtubeListText(search, found.videos, false, options.buttons)),
      plain: joined(opening, youtubeListText(search, found.videos, options.buttons, options.buttons)),
      buttons: options.buttons ? youtubeListButtons(search, found) : [],
    };
  } catch (err) {
    options.signal?.throwIfAborted();
    sendLog(`⚠️ [Agent] the video list was not read: ${errorText(err)}`);
    return null;
  }
}

export function videoListAnswer(list: AnswerVideoList): string {
  return joined(list.before, list.text);
}

export function videoListTurnButtons(list: AnswerVideoList): TurnButton[] {
  return list.buttons.map(({ label, input }) => ({ l: label, i: `/${YTDL_CHAT_FLOW_ID} ${input}` }));
}
