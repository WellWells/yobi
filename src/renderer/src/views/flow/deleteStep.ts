import { showAppNotice } from '../../hooks/useUiNotifications';
import { useFlowStore } from '../../store/useFlowStore';
import { locateStep } from './outline/locateStep';
import { fillTemplate } from '../../../../shared/fillTemplate';

export function deleteStepWithUndo(
  flowId: string,
  stepId: string,
  t: (key: string) => string,
  onUndo?: () => void,
): boolean {
  const store = useFlowStore.getState();
  const index = store.flows.find((flow) => flow.id === flowId)?.steps.findIndex((step) => step.id === stepId) ?? -1;
  const removed = store.removeStep(flowId, stepId);
  if (!removed) return false;
  showAppNotice({
    level: 'info',
    message: fillTemplate(t('flow.step.deleted'), { step: String(index + 1) }),
    undo: {
      label: t('trash.undo'),
      run: () => {
        useFlowStore.getState().restoreRemovedSteps(flowId, removed);
        locateStep(stepId, { mark: true });
        onUndo?.();
      },
    },
  });
  return true;
}
