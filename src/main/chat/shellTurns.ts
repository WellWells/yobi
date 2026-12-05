import { buildOutputMarkdown, titleFromPrompt } from '../output';
import { appendConversationTurn } from './conversationStore';
import { resolveConversationPath } from '../conversationIndex';
import { deliverTempChatResult } from '../tempChat';
import { getLangCache, stripSystemInstruction, t } from '../i18n';
import { sendLog } from '../helpers';
import type { TurnMeta, TurnShell } from '../../shared/conversationDoc';

export interface UnansweredShellTurn {
  prompt: string;
  sent?: string;
  shell: TurnShell;
  conversationPath?: string;
  temporary: boolean;
}

function labelOf(key: string, fallback: string): string {
  const value = t(getLangCache(), key);
  return value && value !== key ? value : fallback;
}

export async function keepUnansweredShellTurn(turn: UnansweredShellTurn): Promise<string | null> {
  const sent = turn.sent ? stripSystemInstruction(turn.sent) : '';
  const meta: TurnMeta = {
    t: new Date().toISOString(),
    sh: turn.shell,
    ...(sent && sent !== turn.prompt ? { sent } : {}),
  };
  try {
    if (turn.temporary) {
      deliverTempChatResult({
        content: buildOutputMarkdown({
          prompt: turn.prompt,
          response: '',
          title: titleFromPrompt(turn.prompt),
          promptLabel: labelOf('md.prompt', 'Prompt'),
          responseLabel: labelOf('md.response', 'Response'),
          timestampLabel: labelOf('md.timestamp', 'Time'),
          turnMeta: meta,
        }),
        turn: { prompt: turn.prompt, response: '', meta },
      });
      return '';
    }
    if (!turn.conversationPath) return null;
    const target = await resolveConversationPath({ path: turn.conversationPath }) ?? turn.conversationPath;
    await appendConversationTurn(target, { prompt: turn.prompt, response: '', meta });
    return target;
  } catch (err: unknown) {
    sendLog(`⚠️ [Shell] Could not keep the command's turn (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
}
