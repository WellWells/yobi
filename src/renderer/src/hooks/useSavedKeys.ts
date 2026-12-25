import { useEffect } from 'react';
import { byokApi, settingsApi } from '../api/electronApi';
import { makeByokGroupModels, makeByokModelOption } from '../config/models';
import { useAppStore } from '../store/appStore';

export function useSavedKeys(): void {
  useEffect(() => {
    let reads = 0;
    let reading = false;
    let follow: (() => void) | undefined;

    const read = async (): Promise<void> => {
      const turn = ++reads;
      reading = true;
      const [snapshot, hidden] = await Promise.all([
        byokApi.getSettings().catch(() => null),
        settingsApi.getHiddenSources().catch(() => null),
      ]);
      if (turn !== reads) return;
      reading = false;
      const store = useAppStore.getState();
      follow?.();
      follow = undefined;
      if (hidden) store.setHiddenSources(hidden);
      else useAppStore.setState({ hiddenSourcesLoaded: false });
      if (!snapshot) {
        useAppStore.setState({ byokModelsLoaded: false });
        return;
      }
      store.setByokGroupModels(makeByokGroupModels(snapshot.groups, snapshot.instances));
      store.setByokModels(snapshot.instances.map(makeByokModelOption));
    };

    const stops = [
      byokApi.onChanged(() => { void read(); }),
      settingsApi.onAiUrlChanged((url, mine) => {
        const before = follow;
        follow = () => { before?.(); useAppStore.getState().followAiUrl(url, mine); };
        if (reading) return;
        follow();
        follow = undefined;
      }),
    ];
    void read();
    return () => stops.forEach((stop) => stop());
  }, []);
}
