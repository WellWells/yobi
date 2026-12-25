import { create } from 'zustand';
import type { ComposerEditorEventPayload } from '../../../../shared/types';
import { composerEditorApi } from '../../api/electronApi';
import { replaceAllText, routeEditorEvent } from '../../components/chat/composerExternalEditor';
import { takesInsertedText } from '../../components/textContextMenu/textMenuTarget';
import { copyToClipboard } from '../../hooks/useCopyFeedback';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { announce } from '../../store/announcerStore';
import { useI18nStore } from '../../store/i18nStore';
import { useFlowStore } from '../../store/useFlowStore';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { applyStepDraft } from './StepDraftButton';

const EDITOR_FIELD = 'data-editor-field';

interface StepField {
  flowId: string;
  stepId: string;
  field: string;
}

interface Session extends StepField {
  id: string;
  base: string;
  stepName: string;
}

const useSessions = create<{ sessions: readonly Session[] }>(() => ({ sessions: [] }));
let listening = false;

function isAt(session: StepField, flowId: string, stepId: string): boolean {
  return session.flowId === flowId && session.stepId === stepId;
}

function endSession(id: string): void {
  useSessions.setState(({ sessions }) => ({ sessions: sessions.filter((one) => one.id !== id) }));
}

function valueOf({ flowId, stepId, field }: StepField): string | null {
  const step = useFlowStore.getState().flows.find(({ id }) => id === flowId)?.steps.find(({ id }) => id === stepId);
  return step ? step.config[field] ?? '' : null;
}

function shownField({ flowId, stepId, field }: StepField): HTMLTextAreaElement | null {
  if (useFlowStore.getState().selectedFlowId !== flowId) return null;
  const marked = document.querySelector(`[data-step-id="${CSS.escape(stepId)}"] [${EDITOR_FIELD}="${field}"]`);
  return marked instanceof HTMLTextAreaElement ? marked : marked?.querySelector('textarea') ?? null;
}

function typeOver(textarea: HTMLTextAreaElement, text: string): void {
  const before = document.activeElement;
  replaceAllText(textarea, text);
  if (before instanceof HTMLElement && before !== textarea && before !== document.body) before.focus({ preventScroll: true });
}

function putBack(session: Session, text: string): boolean {
  const { flowId, stepId, field, base } = session;
  if (valueOf(session) !== base) return false;
  if (text === base) return true;
  const textarea = shownField(session);
  if (textarea) typeOver(textarea, text);
  if (valueOf(session) === base) applyStepDraft(flowId, stepId, field, text, base);
  return true;
}

function offerCopy(session: Session, text: string): void {
  const { t } = useI18nStore.getState();
  showAppNotice({
    level: 'warning',
    title: t('flow.step.editor.dropped'),
    message: fillTemplate(t('flow.step.editor.dropped.hint'), { step: session.stepName }),
    button: {
      label: t('common.copy'),
      run: () => void copyToClipboard(text).then((copied) => {
        if (copied) showAppNotice({ message: t('common.copied') });
        else offerCopy(session, text);
      }),
    },
  });
}

const lost = new Map<string, string>();

function keepLost(id: string, text: string | null): boolean {
  if (!lost.has(id)) return false;
  if (text !== null) lost.set(id, text);
  return true;
}

function receive(session: Session, text: string | null): void {
  if (text === null) return;
  if (!putBack(session, text)) {
    const { id } = session;
    endSession(id);
    lost.set(id, text);
    void composerEditorApi.finish(id).catch(() => null).then((later) => {
      keepLost(id, later);
      const last = lost.get(id) ?? text;
      lost.delete(id);
      offerCopy(session, last);
    });
    return;
  }
  const base = valueOf(session) ?? text;
  useSessions.setState(({ sessions }) => ({ sessions: sessions.map((one) => (one.id === session.id ? { ...one, base } : one)) }));
}

function sayFailed(): void {
  showAppNotice({ title: useI18nStore.getState().t('chat.editor.failed'), level: 'error' });
}

const openSession = (id: string): Session | undefined => useSessions.getState().sessions.find((one) => one.id === id);

function onEditorEvent(event: ComposerEditorEventPayload): void {
  if (keepLost(event.id, event.kind === 'failed' ? null : event.text)) return;
  const session = openSession(event.id);
  if (!session) return;
  if (routeEditorEvent(event, session.id, { onText: (text) => receive(session, text), onFailed: sayFailed }) === 'ended') endSession(session.id);
}

export async function finishStepEditing(flowId: string, stepId: string): Promise<void> {
  const id = useSessions.getState().sessions.find((one) => isAt(one, flowId, stepId))?.id;
  if (!id) return;
  const text = await composerEditorApi.finish(id);
  const session = openSession(id);
  if (keepLost(id, text) || !session) return;
  endSession(id);
  receive(session, text);
  shownField(session)?.focus();
}

export function editorFieldOf(target: EventTarget | null): string | null {
  if (!(target instanceof HTMLTextAreaElement) || !takesInsertedText(target)) return null;
  return target.closest(`[${EDITOR_FIELD}]`)?.getAttribute(EDITOR_FIELD) ?? null;
}

const opening = new Set<string>();

export async function openStepField(at: StepField, stepName: string): Promise<void> {
  const step = `${at.flowId}/${at.stepId}`;
  if (opening.has(step)) return;
  opening.add(step);
  try {
    await openField(at, stepName);
  } finally {
    opening.delete(step);
  }
}

async function openField(at: StepField, stepName: string): Promise<void> {
  await finishStepEditing(at.flowId, at.stepId);
  const base = valueOf(at);
  if (base === null) return;
  if (!listening) {
    listening = true;
    composerEditorApi.onEvent(onEditorEvent);
  }
  const id = await composerEditorApi.open(base, at.field === 'code' ? 'code' : undefined);
  if (!id) {
    sayFailed();
    return;
  }
  useSessions.setState(({ sessions }) => ({ sessions: [...sessions, { ...at, id, base, stepName }] }));
  announce(useI18nStore.getState().t('chat.editor.editing'));
}

export function useStepEditing(flowId: string, stepId: string): boolean {
  return useSessions(({ sessions }) => sessions.some((one) => isAt(one, flowId, stepId)));
}
