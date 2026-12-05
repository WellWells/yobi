import { useEffect, useRef } from 'react';
import { attachmentApi } from '../api/electronApi';
import { useAppStore } from '../store/appStore';
import type { StashedAttachment } from '../../../shared/types';

interface RegionCaptureIntakeOptions {
  addStashed: (stashed: StashedAttachment) => void;
  composerHidden: boolean;
  onNewConversation: () => void;
  focusComposer: () => void;
}

export function useRegionCaptureIntake(options: RegionCaptureIntakeOptions): void {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    let alive = true;
    const collect = (): void => {
      void attachmentApi.takeRegionCapture().then((stashed) => {
        if (!alive || !stashed) return;
        const { addStashed, composerHidden, onNewConversation } = latest.current;
        useAppStore.getState().setView('chat');
        if (composerHidden) onNewConversation();
        addStashed(stashed);
        window.requestAnimationFrame(() => {
          if (alive) latest.current.focusComposer();
        });
      }, () => {});
    };
    collect();
    const unsubscribe = attachmentApi.onRegionCaptureReady(collect);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
}
