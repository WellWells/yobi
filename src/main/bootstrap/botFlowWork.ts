import { isFlowRunAllowed } from '../../shared/botCommandAccess';
import { builtinFlowRight } from '../../shared/builtinFlowRight';
import type { BotPlatform } from '../../shared/types';
import { botRunKey } from '../botChat/activeRuns';
import { beginBotWork, runAsWork, type BotWorkCheck } from '../botChat/botWork';
import type { BotFlowCommandResult } from '../botChat/types';
import { botFlowAdminAllowed, botFlowAllowed, botFlowDeniedText } from '../botPermissions';
import type { FlowManager } from '../flow';
import { QUEUE_CANCELLED } from '../flow/flowQueue';
import { sendLog } from '../helpers';
import { getLangCache, t } from '../i18n';

interface BotFlowAsk {
  platform: BotPlatform;
  flowId: string;
  inputVariable: string;
  input: string;
  userId: string;
  chatId: string;
}

interface StartedFlow<R> {
  taskId: string;
  result: Promise<R>;
}

async function flowRefusal(ask: BotFlowAsk, flowManager: FlowManager): Promise<string | null> {
  const { platform, flowId, input, userId, chatId } = ask;
  if (builtinFlowRight(flowId, input)) {
    return await botFlowAllowed(platform, flowId, userId, chatId, input) ? null : botFlowDeniedText(getLangCache(), flowId, input);
  }
  const admin = await botFlowAdminAllowed(platform, userId, chatId);
  return isFlowRunAllowed(flowManager.getBotCommands(), ask, userId, { admin }) ? null : t(getLangCache(), 'bot.chat.flowNotAllowed');
}

function needsOfFlow(ask: BotFlowAsk, flowManager: FlowManager): BotWorkCheck {
  const right = builtinFlowRight(ask.flowId, ask.input);
  if (right) return ({ rights }) => rights[right];
  const commands = flowManager.getBotCommands();
  return ({ rights, paired, flowAdmin }) => paired && rights.chat && isFlowRunAllowed(commands, ask, ask.userId, { admin: flowAdmin });
}

export async function flowAsBotWork<R extends BotFlowCommandResult>(
  ask: BotFlowAsk,
  flowManager: FlowManager,
  notRun: (error: string, displayError?: string, aborted?: true) => StartedFlow<R>,
  start: (signal: AbortSignal, refused: () => Promise<string | null>) => StartedFlow<R>,
): Promise<StartedFlow<R>> {
  const work = beginBotWork(botRunKey(ask.platform, ask.chatId, ask.userId), needsOfFlow(ask, flowManager));
  const refused = async (): Promise<string | null> => {
    const why = await flowRefusal(ask, flowManager);
    if (why) sendLog(`[Flow] ${ask.platform} flow ${ask.flowId} refused for user ${ask.userId} in chat ${ask.chatId} — not theirs to run there now`);
    return why;
  };
  const begin = async (): Promise<StartedFlow<R>> => {
    const why = await refused();
    if (why) return notRun('Flow command not allowed', why);
    return work.ended() ? notRun(QUEUE_CANCELLED, undefined, true) : runAsWork(work, () => start(work.signal, refused));
  };
  try {
    const { taskId, result } = await begin();
    const told = result.then((ended): R => (
      work.ended() === 'revoked' && !ended.success
        ? { ...ended, aborted: undefined, error: 'Rights withdrawn', displayError: t(getLangCache(), 'bot.stop.rightsChanged') }
        : ended
    ));
    return { taskId, result: told.finally(work.finish) };
  } catch (err) {
    work.finish();
    throw err;
  }
}
