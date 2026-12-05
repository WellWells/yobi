import { IPC } from '../../shared/types';
import type { FlowBuildEvent, FlowBuildFailureReason, FlowBuildPayload } from '../../shared/types';
import { sendToRenderer } from '../helpers';
import { localizeUserFacingError, t } from '../i18n';

type Strings = Record<string, string>;

export function buildFailureText(
  failure: { error: string; reason?: FlowBuildFailureReason },
  strings: Strings,
): string {
  if (failure.reason === 'invalid_output') return t(strings, 'flow.build.failed.invalidOutput');
  return localizeUserFacingError(failure.error, strings);
}

export function localizeBuildEvent(event: FlowBuildEvent, strings: Strings): FlowBuildEvent {
  if (event.kind === 'failed') return { ...event, error: buildFailureText(event, strings) };
  if (event.kind === 'phase' && event.status === 'failed' && event.detail) {
    return { ...event, detail: localizeUserFacingError(event.detail, strings) };
  }
  return event;
}

export function sendBuildEvent(buildId: string, event: FlowBuildEvent, strings: Strings): void {
  sendToRenderer(
    IPC.FLOW_BUILD_PROGRESS,
    { buildId, event: localizeBuildEvent(event, strings) } satisfies FlowBuildPayload,
  );
}
