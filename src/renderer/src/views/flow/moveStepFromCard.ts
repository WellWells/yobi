import { showAppNotice } from '../../hooks/useUiNotifications';
import { MOVE_BLOCKED_MESSAGE, useFlowStore } from '../../store/useFlowStore';
import { noteScopeChange } from './moveNotice';
import { keepStepInPlace, locateStep, STEP_MARK_MS } from './outline/locateStep';

type Direction = 'up' | 'down';

export type MoveClick = Pick<React.MouseEvent, 'clientX' | 'clientY' | 'detail' | 'timeStamp'>;

interface LastMove {
  stepId: string;
  direction: Direction;
  click: MoveClick;
}

const SAME_SPOT_PX = 4;

let lastMove: LastMove | null = null;

export function stepMeant(previous: LastMove | null, stepId: string, direction: Direction, click: MoveClick): string {
  if (!previous || click.detail === 0 || previous.direction !== direction) return stepId;
  const sameSpot = Math.abs(click.clientX - previous.click.clientX) <= SAME_SPOT_PX
    && Math.abs(click.clientY - previous.click.clientY) <= SAME_SPOT_PX;
  return sameSpot && click.timeStamp - previous.click.timeStamp <= STEP_MARK_MS ? previous.stepId : stepId;
}

export function moveStepFromCard(flowId: string, cardStepId: string, direction: Direction, click: MoveClick, t: (key: string) => string): void {
  const store = useFlowStore.getState();
  const before = store.flows.find((flow) => flow.id === flowId)?.steps ?? [];
  const meant = stepMeant(lastMove, cardStepId, direction, click);
  const stepId = before.some((step) => step.id === meant) ? meant : cardStepId;
  const settle = keepStepInPlace(stepId);
  const result = store.moveStep(flowId, stepId, direction);
  lastMove = { stepId, direction, click: { clientX: click.clientX, clientY: click.clientY, detail: click.detail, timeStamp: click.timeStamp } };
  if (result.ok) {
    settle();
    locateStep(stepId, { mark: true });
    noteScopeChange(flowId, stepId, before, t);
    return;
  }
  if (result.reason === 'edge') return;
  showAppNotice({ level: 'warning', message: t(MOVE_BLOCKED_MESSAGE[result.reason]) });
}
