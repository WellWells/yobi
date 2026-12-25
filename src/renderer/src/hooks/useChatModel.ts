import { useCallback, useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { accountApi, settingsApi } from '../api/electronApi';
import { DEFAULT_MODEL_URL, visibleModels } from '../config/models';
import { buildModelStops, nextModelStop, type ModelStop } from '../config/modelStops';
import { isModelGone, selectHiddenSources, useAppStore } from '../store/appStore';
import { isModelUrlHidden, loginRequiredProviderForUrl } from '../../../shared/types';
import type { LoginRequiredProvider } from '../../../shared/types';
import { chooseModelStop, modelStopSources } from './useModelStops';

export interface ChatModel {
  pendingLoginModel: { provider: LoginRequiredProvider; url: string } | null;
  askSignIn: (url: string) => boolean;
  handleAiUrlChange: (nextUrl: string) => void;
  handlePickModel: (stop: ModelStop) => void;
  handleCycleModel: () => void;
  handleLoginConfirm: (provider: LoginRequiredProvider) => void;
  handleLoginCancel: () => void;
}

export function useChatModel(activeModelUrl: string): ChatModel {
  const pickAiUrl = useAppStore((s) => s.pickAiUrl);
  const [pendingLoginModel, setPendingLoginModel] = useState<ChatModel['pendingLoginModel']>(null);

  const selectModel = useCallback((url: string): void => {
    const { aiUrl, savedAiUrl } = useAppStore.getState();
    if (aiUrl === url && savedAiUrl === url) return;
    pickAiUrl(url);
    void settingsApi.updateAiUrl(url);
  }, [pickAiUrl]);

  const leaveModel = useCallback((next: string): void => {
    const { aiUrlOwn, savedAiUrl, setAiUrl } = useAppStore.getState();
    if (aiUrlOwn && savedAiUrl !== activeModelUrl) setAiUrl(savedAiUrl);
    else selectModel(next);
  }, [activeModelUrl, selectModel]);

  const handleCycleModel = useCallback((): void => {
    const state = useAppStore.getState();
    const sources = modelStopSources(state);
    const next = nextModelStop(buildModelStops(sources), state.aiUrl, sources);
    if (!next) return;
    chooseModelStop(next);
    selectModel(next.url);
  }, [selectModel]);

  const aiUrlLoaded = useAppStore((s) => s.aiUrlLoaded);

  const gone = useAppStore((s) => isModelGone(s, activeModelUrl));
  useEffect(() => {
    if (gone && aiUrlLoaded) leaveModel(DEFAULT_MODEL_URL);
  }, [gone, aiUrlLoaded, leaveModel]);

  const hidden = useAppStore(useShallow(selectHiddenSources));
  const hiddenSourcesLoaded = useAppStore((s) => s.hiddenSourcesLoaded);
  useEffect(() => {
    if (!hiddenSourcesLoaded || !aiUrlLoaded) return;
    if (!isModelUrlHidden(activeModelUrl, hidden)) return;
    const next = visibleModels(useAppStore.getState(), hidden)[0];
    if (!next) return;
    leaveModel(next.url);
  }, [activeModelUrl, hidden, hiddenSourcesLoaded, aiUrlLoaded, leaveModel]);

  const askSignIn = useCallback((url: string): boolean => {
    const provider = loginRequiredProviderForUrl(url);
    if (!provider || useAppStore.getState().accountStatuses[provider] !== false) return false;
    setPendingLoginModel({ provider, url });
    return true;
  }, []);

  const handleAiUrlChange = useCallback((nextUrl: string): void => {
    if (askSignIn(nextUrl)) return;
    selectModel(nextUrl);
  }, [askSignIn, selectModel]);

  const handlePickModel = useCallback((stop: ModelStop): void => {
    chooseModelStop(stop);
    handleAiUrlChange(stop.url);
  }, [handleAiUrlChange]);

  const handleLoginConfirm = useCallback((provider: LoginRequiredProvider): void => {
    if (pendingLoginModel) selectModel(pendingLoginModel.url);
    setPendingLoginModel(null);
    void accountApi.openLogin(provider);
  }, [pendingLoginModel, selectModel]);

  const handleLoginCancel = useCallback((): void => setPendingLoginModel(null), []);

  return { pendingLoginModel, askSignIn, handleAiUrlChange, handlePickModel, handleCycleModel, handleLoginConfirm, handleLoginCancel };
}
