import type { LayoutMode } from '../../store/appStore';

export function shouldShowConversationView(args: {
  layoutMode: LayoutMode;
  turnCount: number;
  pendingTurnCount: number;
  hasContent: boolean;
  hasFailedTurn?: boolean;
}): boolean {
  if (!args.hasContent) return false;
  if (args.pendingTurnCount > 0 || args.hasFailedTurn) return true;
  if (args.turnCount === 0) return false;
  return !(args.layoutMode === 'side-by-side' && args.turnCount <= 1);
}
