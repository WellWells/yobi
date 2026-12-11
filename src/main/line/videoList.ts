import { videoListChoices } from '../botChat/videoList';
import type { AnswerVideoList } from '../../shared/types';
import type { LineClient } from './client';
import { lineMenuFits, lineMenuMessage } from './flowMenu';
import { formatLineText } from './format';
import { safePush } from './messaging';

export async function pushVideoList(client: LineClient | null, to: string, list: AnswerVideoList, onLog: (line: string) => void): Promise<void> {
  const text = formatLineText(list.plain);
  const buttons = videoListChoices(list);
  if (client && buttons.length > 0 && lineMenuFits(text, buttons)) {
    try {
      await client.pushFlex(to, lineMenuMessage({ text, buttons, altText: text.split('\n', 1)[0] }));
      return;
    } catch (err: unknown) {
      onLog(`[line] video list not sent as a card: ${String(err)}`);
    }
  }
  await safePush(client, to, formatLineText(list.text), onLog);
}
