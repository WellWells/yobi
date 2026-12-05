import { getBotGrants, setBotPermissions } from '../botPermissions';
import type { BotPairingProfileInput } from '../botChat/types';
import { setBotSelfMark } from '../memory';
import { announceSocketBotRuntime, pairSocketBotUserWithoutCode } from '../socketBotBridge';

export async function pairLineSelfOwner(owner: BotPairingProfileInput): Promise<boolean> {
  if (!pairSocketBotUserWithoutCode('lineSelf', owner)) return false;
  setBotPermissions({ platform: 'lineSelf', userId: owner.userId, grants: [...getBotGrants('lineSelf', owner.userId), 'download', 'preview'] });
  try {
    await setBotSelfMark('lineSelf', owner.userId, true);
  } finally {
    announceSocketBotRuntime('lineSelf');
  }
  return true;
}
