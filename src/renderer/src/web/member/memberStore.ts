import { create } from 'zustand';
import type { ConversationDoc } from '../../../../shared/conversationDoc';
import type { MemberHome, MemberModel, MemberRun } from '../../../../shared/people';
import { IPC, PROVIDERS, PROVIDER_URLS, isByokGroupUrl, isByokUrl } from '../../../../shared/types';
import { getByokTypeIcon, getModelIconByUrl } from '../../config/models';
import { useAppStore } from '../../store/appStore';
import { keep, readKept } from '../webKept';
import { webTransport } from '../webTransport';
import { memberApi } from './memberApi';

interface MemberState {
  home: MemberHome | null;
  open: string | null;
  doc: ConversationDoc | null;
  picked: string | null;
  pickedHere: boolean;
}

const MODEL_KEY = 'yobi-member-model';

export const useMemberStore = create<MemberState>(() => ({ home: null, open: null, doc: null, picked: readKept(MODEL_KEY), pickedHere: false }));

export function pickModel(url: string): void {
  keep(MODEL_KEY, url);
  useMemberStore.setState({ picked: url, pickedHere: true });
}

export function useMemberModel(): string | null {
  return useMemberStore(({ home, picked }) => (home?.models.find(({ url }) => url === picked) ?? home?.models[0])?.url ?? null);
}

function offerModels(models: readonly MemberModel[]): void {
  const given = new Set(models.map(({ url }) => url));
  useAppStore.setState({
    hiddenProviders: PROVIDERS.filter((provider) => !given.has(PROVIDER_URLS[provider])),
    byokModels: models
      .filter(({ url }) => isByokUrl(url) || isByokGroupUrl(url))
      .map(({ url, label, type }) => ({ url, label, icon: type ? getByokTypeIcon(type) : getModelIconByUrl(url) })),
  });
}

useMemberStore.subscribe(({ home }, before) => {
  const run = home?.run ?? null;
  if (run === (before.home?.run ?? null)) return;
  useAppStore.setState({
    pendingTurns: run
      ? { [run.conversationId]: [{ sendId: run.conversationId, prompt: run.prompt, ...(run.progress ? { doing: run.progress } : {}) }] }
      : {},
  });
});

let looks = 0;

export async function refresh(): Promise<void> {
  looks += 1;
  const mine = looks;
  const { open } = useMemberStore.getState();
  const [home, read] = await Promise.all([memberApi.home(), open ? memberApi.read(open) : null]);
  if (mine !== looks) return;
  offerModels(home.models);
  useMemberStore.setState({ home, doc: read?.doc ?? null, open: read ? open : null });
}

export async function openConversation(id: string | null): Promise<void> {
  if (useMemberStore.getState().open === id) return;
  useMemberStore.setState({ open: id, doc: null });
  await refresh();
}

export async function ask(text: string, model: string): Promise<string | null> {
  const { open } = useMemberStore.getState();
  const answer = await memberApi.ask({ ...(open ? { conversationId: open } : {}), text, model });
  if (!answer.ok) return answer.message;
  if (useMemberStore.getState().open === open) useMemberStore.setState({ open: answer.conversationId });
  await refresh().catch(() => undefined);
  return null;
}

export function followMember(): void {
  webTransport.on(IPC.MEMBER_CHANGED, () => { void refresh().catch(() => undefined); });
  webTransport.on(IPC.MEMBER_RUN, (_event: unknown, run: MemberRun) => {
    const { home } = useMemberStore.getState();
    if (home) useMemberStore.setState({ home: { ...home, run } });
  });
}
