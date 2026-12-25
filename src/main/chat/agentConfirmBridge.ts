import type { BrowserWindow } from 'electron';
import { IPC } from '../../shared/types';
import type { AgentConfirmChoice, AgentConfirmPayload, AgentConfirmRequestData } from '../../shared/types';
import type { ActionForm, ConfirmReply, FormAnswer, FormPreviewReply } from '../../shared/actionForm';
import type { ConfirmReview } from '../flow/agent/confirmReview';
import { createEntityId } from '../flow/flowPersistence';
import { sendLog } from '../helpers';
import { currentWebCaller } from '../webClient/webCaller';
import type { WebCaller } from '../webClient/webCaller';

export type AgentConfirmAnswer = AgentConfirmChoice | 'unanswered' | 'redirected';

interface Waiting {
  device: string | undefined;
  runId: string | undefined;
  review: ConfirmReview | undefined;
  checking: { said: string; reply: Promise<ConfirmReply> } | 'preview' | null;
  ended: Promise<typeof GONE>;
  settle: (answer: AgentConfirmAnswer, byPage?: boolean) => void;
  extend: () => void;
}

const waiting = new Map<string, Waiting>();

const CONFIRM_TIMEOUT_MS = 10 * 60_000;
const CONFIRM_LONGEST_MS = 60 * 60_000;

const GONE = { ok: false, gone: true } as const;
const whole = (key: string) => ({ ok: false as const, errors: { '': { key } } });
const UNREADABLE = whole('agent.confirm.form.error.unreadable');
const CHECKING = whole('agent.confirm.form.error.checking');

const decided = new Map<string, { device: string | undefined; said: string }>();
const DECIDED_KEPT = 50;

function decide(id: string, entry: Waiting, choice: AgentConfirmChoice, said: string): ConfirmReply {
  decided.set(id, { device: entry.device, said });
  if (decided.size > DECIDED_KEPT) decided.delete(decided.keys().next().value ?? '');
  entry.settle(choice, true);
  return { ok: true };
}

export async function resolveAgentConfirm(id: unknown, choice: unknown, answer?: unknown): Promise<ConfirmReply> {
  if (typeof id !== 'string') return GONE;
  const device = currentWebCaller()?.keyId;
  const said = JSON.stringify([choice, answer]);
  const entry = waiting.get(id);
  if (!entry || entry.device !== device) {
    const before = entry ? undefined : decided.get(id);
    return before && before.device === device && before.said === said ? { ok: true } : GONE;
  }
  if (choice === 'deny') return decide(id, entry, 'deny', said);
  if (choice !== 'approve' && choice !== 'approveAlways') return UNREADABLE;
  const { review } = entry;
  if (!review?.form) return decide(id, entry, choice, said);
  if (entry.checking) return entry.checking !== 'preview' && entry.checking.said === said ? entry.checking.reply : CHECKING;

  const check = async (): Promise<ConfirmReply> => {
    const result = await Promise.race([review.approve(answer), entry.ended]);
    if (waiting.get(id) !== entry || 'gone' in result) return GONE;
    entry.checking = null;
    if (!result.ok) {
      entry.extend();
      return result;
    }
    result.commit();
    return decide(id, entry, 'approve', said);
  };
  entry.extend();
  const reply = check();
  entry.checking = { said, reply };
  return reply;
}

function onlyStillHere(answer: unknown): boolean {
  const edits = (answer as Partial<FormAnswer> | null | undefined)?.edits;
  return typeof edits === 'object' && edits !== null && Object.keys(edits).length === 0;
}

export async function previewAgentConfirm(id: unknown, answer: unknown): Promise<FormPreviewReply> {
  const entry = typeof id === 'string' ? waiting.get(id) : undefined;
  if (!entry || entry.device !== currentWebCaller()?.keyId || !entry.review?.form) return GONE;
  const { review } = entry;
  if (entry.checking) return onlyStillHere(answer) && review.form ? { ok: true, form: review.form } : CHECKING;
  entry.extend();
  entry.checking = 'preview';
  const result = await Promise.race([review.preview(answer), entry.ended]);
  if (waiting.get(id as string) !== entry) return GONE;
  entry.checking = null;
  return result;
}

export function redirectAgentConfirms(runId: string): number {
  return settleOfRun(runId, 'redirected');
}

export function cancelAgentConfirmsOf(runId: string): number {
  return settleOfRun(runId, 'deny');
}

function settleOfRun(runId: string, choice: AgentConfirmAnswer): number {
  const entries = [...waiting.values()].filter((entry) => entry.runId === runId);
  for (const entry of entries) entry.settle(choice);
  return entries.length;
}

interface Screen {
  device?: string;
  watch?: (gone: () => void) => void;
  show: (payload: AgentConfirmPayload) => void;
  closed: (id: string, byPage: boolean) => void;
}

function ask(screen: Screen, request: AgentConfirmRequestData, runId: string | undefined, review: ConfirmReview | undefined): Promise<AgentConfirmAnswer> {
  const id = createEntityId();
  return new Promise<AgentConfirmAnswer>((resolve) => {
    let timer: NodeJS.Timeout | undefined;
    let latest = Date.now() + CONFIRM_LONGEST_MS;
    let end = (_gone: typeof GONE): void => undefined;
    const entry: Waiting = {
      device: screen.device,
      runId,
      review,
      checking: null,
      ended: new Promise((done) => { end = done; }),
      settle: (answer, byPage = false) => {
        if (!waiting.delete(id)) return;
        clearTimeout(timer);
        end(GONE);
        screen.closed(id, byPage);
        resolve(answer);
      },
      extend: () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          sendLog('🔒 [Agent] a confirmation went unanswered — not run');
          entry.settle('unanswered');
        }, Math.min(CONFIRM_TIMEOUT_MS, Math.max(0, latest - Date.now())));
      },
    };
    waiting.set(id, entry);
    entry.extend();
    screen.watch?.(() => entry.settle('unanswered'));

    const show = (form: ActionForm | null): void => {
      if (waiting.get(id) !== entry) return;
      latest = Date.now() + CONFIRM_LONGEST_MS;
      entry.extend();
      const { summary, ...facts } = request as AgentConfirmRequestData & { summary?: string };
      screen.show({ ...(form ? { ...facts, form } : request), id, ...(runId ? { runId } : {}) } as AgentConfirmPayload);
    };
    if (!review) {
      show(null);
      return;
    }
    review.compose().catch((err: unknown) => {
      sendLog(`⚠️ [Agent] no form for a confirmation, its rows instead: ${err instanceof Error ? err.name : 'error'}`);
      return null;
    }).then(show);
  });
}

export function askRenderer(
  win: BrowserWindow | null,
  request: AgentConfirmRequestData,
  runId?: string,
  review?: ConfirmReview,
): Promise<AgentConfirmAnswer> {
  if (!win || win.isDestroyed()) return Promise.resolve('unanswered');
  let detach = (): void => undefined;
  return ask({
    watch: (gone) => {
      win.once('closed', gone);
      detach = () => { win.removeListener('closed', gone); };
    },
    show: (payload) => {
      if (win.isMinimized()) win.restore();
      win.show();
      win.webContents.send(IPC.AGENT_CONFIRM_SHOW, payload);
    },
    closed: (id, byPage) => {
      detach();
      if (!win.isDestroyed()) win.webContents.send(IPC.AGENT_CONFIRM_DISMISS, id, byPage);
    },
  }, request, runId, review);
}

export function askBrowser(web: WebCaller, request: AgentConfirmRequestData, runId?: string, review?: ConfirmReview): Promise<AgentConfirmAnswer> {
  return ask({
    device: web.keyId,
    show: (payload) => web.send(IPC.AGENT_CONFIRM_SHOW, [payload], payload.id),
    closed: (id, byPage) => {
      web.forget(id);
      web.send(IPC.AGENT_CONFIRM_DISMISS, [id, byPage]);
    },
  }, request, runId, review);
}
