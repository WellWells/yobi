import { useEffect, useMemo } from 'react';
import { useFlowStore } from '../store/useFlowStore';
import { useSavedFlows } from '../store/useSavedFlows';
import { followWatchMissing, useWatchMissingStore } from '../store/useWatchMissingStore';
import { followLinePc, useLinePcStore } from '../store/useLinePcStore';
import { collectFlowIssues } from '../../../shared/flowIssues';
import type { ConnectorCommandClash, FlowIssue } from '../../../shared/flowIssues';
import { useMcpCommandAssignment } from './useMcpCommands';

export function useFlowIssues(source: 'saved' | 'draft' = 'saved'): Map<string, FlowIssue[]> {
  const saved = useSavedFlows();
  const draft = useFlowStore((s) => (source === 'draft' ? s.flows : null));
  const flows = draft ?? saved;
  const watchMissing = useWatchMissingStore((s) => s.missing);
  useEffect(followWatchMissing, []);
  const linePcOff = useLinePcStore((s) => s.off);
  useEffect(followLinePc, []);
  const { clashes } = useMcpCommandAssignment();
  const shadowKey = JSON.stringify(clashes
    .filter((clash) => clash.owner.kind === 'flow')
    .map(({ command, owner, server }): ConnectorCommandClash => ({ command, owner, server: { name: server.name } })));
  return useMemo(
    () => collectFlowIssues(flows, JSON.parse(shadowKey) as ConnectorCommandClash[], watchMissing, linePcOff),
    [flows, shadowKey, watchMissing, linePcOff],
  );
}
