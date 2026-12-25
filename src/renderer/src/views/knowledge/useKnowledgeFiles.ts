import { useCallback, useEffect, useRef, useState } from 'react';
import { knowledgeApi } from '../../api/electronApi';
import { useKnowledgeStore } from '../../store/useKnowledgeStore';
import type { KnowledgeFile } from '../../../../shared/knowledgeStatus';
import { keepUnchanged } from '../../utils/keepUnchanged';
import { applyAnalysisEvent } from './knowledgeFileRows';
import type { KnowledgeRowAnalysis } from './knowledgeFileRows';

const RELOAD_THROTTLE_MS = 600;

export interface KnowledgeFilesState {
  files: KnowledgeFile[];
  loaded: boolean;
  failed: boolean;
  analysis: Record<string, KnowledgeRowAnalysis>;
  reload: () => void;
}

export function useKnowledgeFiles(kbId: string, rel?: string): KnowledgeFilesState {
  const [files, setFiles] = useState<KnowledgeFile[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [analysis, setAnalysis] = useState<Record<string, KnowledgeRowAnalysis>>({});
  const status = useKnowledgeStore((s) => s.statuses[kbId]);
  const drawnStatus = useRef(status);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef(true);

  const load = useCallback(() => {
    void knowledgeApi.files(kbId, rel).then((result) => {
      if (!live.current) return;
      setFiles((held) => keepUnchanged(held, result.files, (file) => file.path));
      setLoaded(true);
      setFailed(false);
      setAnalysis((current) => result.analysis.reduce(applyAnalysisEvent, current));
    }, () => { if (live.current) setFailed(true); });
  }, [kbId, rel]);

  const reload = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      load();
    }, RELOAD_THROTTLE_MS);
  }, [load]);

  useEffect(() => {
    live.current = true;
    load();
    return () => {
      live.current = false;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [load]);

  useEffect(() => {
    if (rel !== undefined && status === drawnStatus.current) return;
    drawnStatus.current = status;
    if (status || rel !== undefined) reload();
  }, [status, rel, reload]);

  useEffect(() => knowledgeApi.onAnalysis((event) => {
    if (event.kbId !== kbId) return;
    setAnalysis((current) => applyAnalysisEvent(current, event));
    if (event.state === 'done') reload();
  }), [kbId, reload]);

  return { files, loaded, failed: failed && !loaded, analysis, reload };
}
