import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../../store/appStore';
import { draftKey, useAnswerEditStore } from '../../store/answerEditStore';
import { useWritingToolsStore } from '../../store/writingToolsStore';
import { RewriteResultCard } from './RewriteResultCard';

interface RewriteCardHostProps {
  path: string;
  t: (key: string) => string;
}

export const RewriteCardHost: React.FC<RewriteCardHostProps> = ({ path, t }) => {
  const job = useWritingToolsStore((s) => s.job);
  const anchor = useWritingToolsStore((s) => s.anchor);
  const fileContent = useAppStore((s) => s.fileContent);
  const editing = useAnswerEditStore((s) => (
    job ? Boolean(s.drafts[draftKey(job.target.path, job.target.turnIndex)]) : false
  ));
  const [holder, setHolder] = useState<HTMLElement | null>(null);

  const jobId = job?.id ?? null;
  const shown = job !== null && job.target.kind === 'file' && job.target.path === path;
  const turnIndex = job?.target.turnIndex ?? -1;

  useLayoutEffect(() => {
    if (!shown) {
      setHolder(null);
      return;
    }
    if (anchor?.isConnected) {
      const placed = document.createElement('div');
      placed.setAttribute('data-find-omit', '');
      placed.setAttribute('data-selection-ignore', '');
      anchor.after(placed);
      setHolder(placed);
      return () => placed.remove();
    }
    setHolder(document.querySelector<HTMLElement>(`[data-rewrite-slot="${turnIndex}"]`));
    return undefined;
  }, [shown, anchor, jobId, turnIndex, fileContent, editing]);

  if (!shown || !holder || !job) return null;
  return createPortal(<RewriteResultCard job={job} t={t} />, holder);
};
