import { dailyAllowance } from '../botPermissions/dailyAllowance';

export interface LineManagerCheck {
  isPairedUser: (userId: string) => boolean;
  isFlowAdmin?: (chatId: string, userId: string) => Promise<boolean>;
  onLog: (message: string) => void;
}

export async function isLineManager(event: { userId: string; chatId: string; chatKind: string }, check: LineManagerCheck): Promise<boolean> {
  if (event.chatKind !== 'user' || event.chatId !== event.userId || !check.isPairedUser(event.userId)) return false;
  try {
    return (await check.isFlowAdmin?.(event.chatId, event.userId)) === true;
  } catch (err: unknown) {
    check.onLog(`[line] could not read whether ${event.userId} is an admin: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

export const LINE_MANAGER_PUSHES_DAILY = 10;

const managerPushes = dailyAllowance(LINE_MANAGER_PUSHES_DAILY);

export function takeLineManagerPush(now: Date = new Date()): boolean {
  return managerPushes.take(now);
}

export function __resetLineManagerPushes(): void {
  managerPushes.reset();
}
