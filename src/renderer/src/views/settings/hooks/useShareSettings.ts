import { useCallback, useEffect, useRef, useState } from 'react';
import { shareApi } from '../../../api/electronApi';
import { DEFAULT_SHARE_INSTANCE } from '../../../../../shared/types';

export function useShareSettings() {
  const [instanceUrl, setInstanceUrl] = useState(DEFAULT_SHARE_INSTANCE);
  const [draft, setDraft] = useState(DEFAULT_SHARE_INSTANCE);
  const turn = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    const seq = ++turn.current;
    const settings = await shareApi.getSettings();
    if (seq !== turn.current) return;
    setInstanceUrl(settings.instanceUrl);
    setDraft(settings.instanceUrl);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const commitInstanceUrl = useCallback((): void => {
    const next = draft.trim() || DEFAULT_SHARE_INSTANCE;
    if (next === instanceUrl) {
      setDraft(instanceUrl);
      return;
    }
    const seq = ++turn.current;
    const sent = draft;
    void shareApi.updateSettings({ instanceUrl: next }).then((saved) => {
      if (seq !== turn.current) return;
      setInstanceUrl(saved.instanceUrl);
      setDraft((current) => (current === sent ? saved.instanceUrl : current));
    });
  }, [draft, instanceUrl]);

  return { instanceUrl, draft, setDraft, commitInstanceUrl, load };
}
