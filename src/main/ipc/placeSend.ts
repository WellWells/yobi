import { sendChatTurn } from '../chat/chatRuns';
import { pickConversationTitle } from '../../shared/conversationTitle';
import { IPC } from '../../shared/types';
import type { PlaceWidget } from '../../shared/widgets/place';
import { deliverCommandResultToTempChat, saveCommandOutput } from '../chat/commandOutput';
import { listOutputFiles } from '../files';
import { sendLog, sendToRenderer } from '../helpers';
import { placeReplyTo, placeTurnOf, placeTurnShown, type PlaceTurn } from '../maps/placeReply';
import { isTempChatMode } from '../tempChat';

type Strings = Record<string, string>;

export interface PlaceAnswer extends PlaceTurn {
  media: string[];
  widgets: PlaceWidget[];
  startedAt: number;
  temporary: boolean;
}

export async function readPlaceAnswer(text: string, strings: Strings, signal?: AbortSignal): Promise<PlaceAnswer | null> {
  const startedAt = Date.now();
  const reply = await placeReplyTo(text, strings, signal);
  return reply && { ...placeTurnOf(reply, strings), ...await placeTurnShown(reply, signal), startedAt, temporary: isTempChatMode() };
}

export async function landPlaceAnswer(
  send: { prompt: string; sendId: string; conversationPath: string },
  place: PlaceAnswer,
  strings: Strings,
): Promise<void> {
  const { prompt, sendId } = send;
  const result = {
    markdownOptions: {
      prompt,
      response: place.answer,
      title: pickConversationTitle({ resolved: place.title, prompt }),
      provider: place.source,
      providerLabel: strings['md.provider'] ?? 'Provider',
      promptLabel: strings['md.prompt'] ?? 'Prompt',
      responseLabel: strings['md.response'] ?? 'Response',
      timestampLabel: strings['md.timestamp'] ?? 'Time',
    },
    prompt,
    response: place.answer,
    providerLabel: place.source,
    startedAt: place.startedAt,
    ...(place.media.length > 0 ? { chatMedia: place.media } : {}),
    ...(place.place ? { place: place.place } : {}),
    ...(place.widgets.length > 0 ? { widgets: place.widgets } : {}),
  };
  let conversationPath = '';
  if (place.temporary) {
    deliverCommandResultToTempChat(result);
  } else {
    conversationPath = await saveCommandOutput({ ...result, conversationPath: send.conversationPath || undefined });
    sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
  }
  sendChatTurn({ sendId, conversationPath, phase: 'done', prompt, response: place.answer });
  sendLog(`🗺️ Place shown without a model: ${place.title || prompt}`);
}
