import { create } from 'zustand';
import { ADDRESS_TEXT_MAX, modelArg, readAddress, writeAddress, type AddressArgs } from '../../../shared/addressArgs';
import {
  buildByokGroupUrl, buildByokUrl, isModelUrlHidden, loginRequiredProviderForUrl, PROVIDER_URLS,
} from '../../../shared/types';
import { accountApi, byokApi, settingsApi, tempChatApi } from '../api/electronApi';
import { showAppNotice } from '../hooks/useUiNotifications';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { draftsAreOf, keepDraft, keepDraftFromLink, keepFiles, keptAddress, keptDraft, keptFiles, rememberAddress } from '../utils/keptDraft';
import { useMemberStore } from './member/memberStore';
import { returnToPlace } from './webPlace';

export const useDraftQuestion = create<{ answer: ((replace: boolean) => void) | null }>(() => ({ answer: null }));

function mayApply(text: string, otherModel: boolean): Promise<boolean> {
  const files = keptFiles().length > 0;
  const draft = keptDraft();
  const lost = text ? files || (draft.trim() !== '' && draft !== text) : files && otherModel;
  if (!lost) return Promise.resolve(true);
  return new Promise((resolve) => {
    useDraftQuestion.setState({ answer: (replace) => { useDraftQuestion.setState({ answer: null }); resolve(replace); } });
  });
}

function putInComposer(text: string): void {
  if (!text) return;
  keepFiles([]);
  keepDraft(text);
  keepDraftFromLink(true);
}

function say(key: string): void {
  showAppNotice({ message: useI18nStore.getState().t(key), level: 'warning' });
}

function fits({ text }: AddressArgs): boolean {
  if (text.length <= ADDRESS_TEXT_MAX) return true;
  say('web.address.tooLong');
  return false;
}

function asksFor(args: AddressArgs): string {
  return writeAddress('', args);
}

async function usableModels(): Promise<(name: string) => string | null> {
  try {
    const [hidden, accounts, keys] = await Promise.all([settingsApi.getHiddenSources(), accountApi.getStatuses(), byokApi.getSettings()]);
    const signedOut = new Set(accounts.filter(({ loggedIn }) => !loggedIn).map(({ provider }) => provider));
    const usable = [
      ...Object.values(PROVIDER_URLS),
      ...keys.instances.map(({ id }) => buildByokUrl(id)),
      ...keys.groups.filter(({ memberIds }) => memberIds.length > 0).map(({ id }) => buildByokGroupUrl(id)),
    ].filter((url) => {
      const site = loginRequiredProviderForUrl(url);
      return !isModelUrlHidden(url, hidden) && !(site && signedOut.has(site));
    });
    return (name) => usable.find((url) => modelArg(url) === name) ?? null;
  } catch {
    return () => null;
  }
}

async function startTemporary(): Promise<boolean> {
  try {
    await tempChatApi.setMode(true);
    useAppStore.getState().setTempChatMode(true);
    return true;
  } catch {
    say('web.address.failed');
    return false;
  }
}

function keepAddress(now: () => AddressArgs): () => void {
  const show = (): void => {
    const search = writeAddress(location.search, now());
    if (search !== location.search) history.replaceState(history.state, '', `${location.pathname}${search}${location.hash}`);
    rememberAddress(search);
  };
  window.addEventListener('popstate', show);
  show();
  return show;
}

export async function openAsAsked(): Promise<void> {
  draftsAreOf('');
  const asked = readAddress(location.search);
  const before = readAddress(keptAddress());
  const [find, computers] = await Promise.all([
    asked.model || before.model ? usableModels() : (): null => null,
    settingsApi.getAiUrl().catch(() => null),
  ]);
  if (computers) useAppStore.setState({ aiUrl: computers, savedAiUrl: computers });
  const [named, previous] = [find(asked.model), find(before.model)];
  if (asked.model && !named) say('web.address.noModel');

  const link = { ...asked, model: named ? asked.model : '' };
  const news = fits(asked) && (link.text !== '' || !['', asksFor(before)].includes(asksFor(link)));
  const agreed = news && await mayApply(link.text, named !== null && named !== (previous ?? computers));
  const asks = asksFor(asked) !== '';
  const temporary = agreed || !asks ? asked.temporary : before.temporary;
  const follows = (!temporary || await startTemporary()) && agreed;
  if (follows) putInComposer(link.text);
  const own = asks ? (follows && named) || previous : null;
  if (own) useAppStore.getState().openWithAiUrl(own);
  await returnToPlace(follows);

  const show = keepAddress(() => {
    const { tempChatMode, aiUrl, aiUrlOwn } = useAppStore.getState();
    return { text: '', temporary: tempChatMode, model: aiUrlOwn ? modelArg(aiUrl) : '' };
  });
  useAppStore.subscribe((now, was) => {
    if (now.tempChatMode !== was.tempChatMode || now.aiUrl !== was.aiUrl || now.aiUrlOwn !== was.aiUrlOwn) show();
  });
}

export async function openMemberAsAsked(): Promise<void> {
  const { home } = useMemberStore.getState();
  draftsAreOf(`member ${home?.id ?? ''}`);
  const asked = readAddress(location.search);
  const find = (name: string): string | null => home?.models.find(({ url }) => modelArg(url) === name)?.url ?? null;
  const [named, previous] = [find(asked.model), find(readAddress(keptAddress()).model)];
  if (asked.temporary) say('web.address.noTemporary');
  else if (asked.model && !named) say('web.address.noModel');
  const follows = !asked.temporary && fits(asked) && await mayApply(asked.text, false);
  if (follows) putInComposer(asked.text);
  const own = asksFor(asked) ? (follows && named) || previous : null;
  if (own) useMemberStore.setState({ picked: own, pickedHere: true });

  const show = keepAddress(() => {
    const { home: now, picked, pickedHere } = useMemberStore.getState();
    const given = pickedHere && now?.models.some(({ url }) => url === picked);
    return { text: '', temporary: false, model: given && picked ? modelArg(picked) : '' };
  });
  useMemberStore.subscribe((now, was) => { if (now.home !== was.home || now.picked !== was.picked || now.pickedHere !== was.pickedHere) show(); });
}
