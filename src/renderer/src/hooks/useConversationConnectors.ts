import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/appStore';
import { useMcpStore } from '../store/useMcpStore';
import { useKnowledgeStore } from '../store/useKnowledgeStore';
import { KB_CONNECTOR_PREFIX, kbConnectorId, readKnowledgeFileScope } from '../../../shared/knowledgeBase';
import type { KnowledgeFileScope } from '../../../shared/knowledgeBase';
import { agentApi } from '../api/electronApi';
import type { KeywordCandidate } from '../../../shared/connectorKeywords';
import { reachableOnSend } from '../../../shared/mcpConnectOnUse';

function scopeKey(ids: readonly string[], web: boolean, webOff: boolean, agent: boolean, knowledgeOnly = false, files?: KnowledgeFileScope): string {
  return `${agent ? 'a' : '-'}${knowledgeOnly ? 'k' : '-'}${web ? 'w' : webOff ? 'x' : '-'}:${[...ids].sort().join(',')}:${files ? JSON.stringify(files) : ''}`;
}

function isKnowledgeId(id: string): boolean {
  return id.startsWith(KB_CONNECTOR_PREFIX);
}

export function webForRun(web: boolean, webOff: boolean): boolean | undefined {
  if (web) return true;
  return webOff ? false : undefined;
}

export interface ConversationConnectors {
  connectors: KeywordCandidate[];
  activeIds: readonly string[];
  web: boolean;
  webOff: boolean;
  toggleWeb: () => void;
  setWeb: (next: boolean) => void;
  optOutWeb: () => void;
  agent: boolean;
  setAgent: (next: boolean) => void;
  knowledgeOnly: boolean;
  setKnowledgeOnly: (next: boolean) => void;
  knowledgeFiles: KnowledgeFileScope | undefined;
  setKnowledgeFiles: (next: KnowledgeFileScope | undefined) => void;
  discloseAll: (ids: readonly string[]) => readonly string[];
  toggle: (id: string) => readonly string[];
  remove: (ids: readonly string[]) => readonly string[];
  clear: () => void;
  replace: (ids: readonly string[]) => void;
}

export function useConversationConnectors(
  onRestored: (ids: readonly string[]) => void,
): ConversationConnectors {
  const servers = useMcpStore(useShallow((s) => s.servers));
  const selectedPath = useAppStore((s) => (
    s.selectedFile?.notion || (s.conversation?.thread.notion && s.conversation.provider === 'Notion')
      ? ''
      : s.selectedFile?.path ?? ''
  ));
  const threadConnectors = useAppStore((s) => s.conversation?.thread.mcp);
  const threadKnowledge = useAppStore((s) => s.conversation?.thread.kb);
  const threadWeb = useAppStore((s) => s.conversation?.thread.web);
  const threadAgent = useAppStore((s) => s.conversation?.thread.agent);
  const threadKnowledgeOnly = useAppStore((s) => s.conversation?.thread.kbOnly);
  const threadKnowledgeFiles = useAppStore((s) => s.conversation?.thread.kbFiles);
  const conversationLoaded = useAppStore((s) => s.conversation !== null);
  const [activeIds, setActiveIds] = useState<readonly string[]>([]);
  const [web, setWebState] = useState(false);
  const [webOff, setWebOff] = useState(false);
  const [agent, setAgent] = useState(false);
  const [onlyChosen, setOnlyChosen] = useState(false);
  const [chosenFiles, setChosenFiles] = useState<KnowledgeFileScope | undefined>(undefined);

  const bases = useKnowledgeStore(useShallow((s) => s.bases));
  const connectors = useMemo<KeywordCandidate[]>(
    () => [
      ...servers
        .filter((server) => server.agentEnabled !== false)
        .map((server) => ({
          id: server.id,
          name: server.name,
          url: server.url,
          connected: reachableOnSend(server),
        })),
      ...bases.map((kb) => ({ id: kbConnectorId(kb.id), name: kb.name, url: '', connected: true, knowledge: true, aliases: kb.aliases })),
    ],
    [servers, bases],
  );
  const knownIds = useMemo(() => new Set(connectors.map((c) => c.id)), [connectors]);

  const previousPath = useRef<string | null>(null);
  const restoredFor = useRef<string | null>(null);
  const persisted = useRef<{ path: string; key: string }>({ path: '', key: '' });

  useEffect(() => {
    setActiveIds((current) => (current.every((id) => knownIds.has(id))
      ? current
      : current.filter((id) => knownIds.has(id))));
  }, [knownIds]);

  useEffect(() => {
    const previous = previousPath.current;
    previousPath.current = selectedPath;
    if (previous !== selectedPath && (previous === '' || selectedPath === '')) {
      restoredFor.current = selectedPath;
      return;
    }
    if (!selectedPath || restoredFor.current === selectedPath || !conversationLoaded) return;
    restoredFor.current = selectedPath;
    const stored = [...(threadConnectors ?? []), ...(threadKnowledge ?? []).map(kbConnectorId)];
    const storedWeb = threadWeb === true;
    const storedWebOff = threadWeb === false;
    const storedAgent = threadAgent === true;
    const storedOnly = threadKnowledgeOnly === true;
    const storedFiles = storedOnly ? readKnowledgeFileScope(threadKnowledgeFiles, threadKnowledge ?? []) : undefined;
    persisted.current = { path: selectedPath, key: scopeKey(stored, storedWeb, storedWebOff, storedAgent, storedOnly, storedFiles) };
    const restored = stored.filter((id) => knownIds.has(id));
    setActiveIds(restored);
    setWebState(storedWeb);
    setWebOff(storedWebOff);
    setAgent(storedAgent);
    setOnlyChosen(storedOnly);
    setChosenFiles(storedFiles);
    if (restored.length > 0) onRestored(restored);
  }, [selectedPath, conversationLoaded, threadConnectors, threadKnowledge, threadKnowledgeFiles, threadWeb, threadAgent, threadKnowledgeOnly, knownIds, onRestored]);

  const knowledgeOnly = onlyChosen && activeIds.some(isKnowledgeId);
  const knowledgeFiles = useMemo(
    () => (knowledgeOnly ? readKnowledgeFileScope(chosenFiles, activeIds.filter(isKnowledgeId).map((id) => id.slice(KB_CONNECTOR_PREFIX.length))) : undefined),
    [knowledgeOnly, chosenFiles, activeIds],
  );

  useEffect(() => {
    if (!selectedPath) return;
    const key = scopeKey(activeIds, web, webOff, agent, knowledgeOnly, knowledgeFiles);
    if (persisted.current.path === selectedPath && persisted.current.key === key) return;
    persisted.current = { path: selectedPath, key };
    void agentApi.setConversationConnectors(selectedPath, [...activeIds], webForRun(web, webOff), agent, knowledgeOnly, knowledgeFiles);
  }, [selectedPath, activeIds, web, webOff, agent, knowledgeOnly, knowledgeFiles]);

  const discloseAll = useCallback((ids: readonly string[]): readonly string[] => {
    const additions = [...new Set(ids)].filter((id) => knownIds.has(id) && !activeIds.includes(id));
    if (additions.length === 0) return activeIds;
    if (additions.some((id) => !isKnowledgeId(id))) { setOnlyChosen(false); setChosenFiles(undefined); }
    const next = [...activeIds, ...additions];
    setActiveIds(next);
    return next;
  }, [activeIds, knownIds]);

  const remove = useCallback((ids: readonly string[]): readonly string[] => {
    const dropped = new Set(ids);
    const next = activeIds.filter((id) => !dropped.has(id));
    if (next.length === activeIds.length) return activeIds;
    setActiveIds(next);
    return next;
  }, [activeIds]);

  const toggle = useCallback((id: string): readonly string[] => (activeIds.includes(id)
    ? remove([id])
    : discloseAll([id])), [activeIds, remove, discloseAll]);

  const clear = useCallback((): void => {
    setActiveIds([]);
    setOnlyChosen(false);
    setChosenFiles(undefined);
  }, []);
  const replace = useCallback((ids: readonly string[]): void => setActiveIds(ids.filter((id) => knownIds.has(id))), [knownIds]);

  const toggleWeb = useCallback((): void => {
    if (!web) { setOnlyChosen(false); setChosenFiles(undefined); }
    setWebState(!web);
    setWebOff(web);
  }, [web]);
  const setKnowledgeOnly = useCallback((next: boolean): void => {
    setOnlyChosen(next);
    if (!next) setChosenFiles(undefined);
    if (next) setWebState(false);
  }, []);
  const setKnowledgeFiles = useCallback((next: KnowledgeFileScope | undefined): void => {
    setChosenFiles(next);
    if (!next) return;
    setOnlyChosen(true);
    setWebState(false);
  }, []);
  const setWeb = useCallback((next: boolean): void => {
    setWebState(next);
    setWebOff(false);
  }, []);
  const optOutWeb = useCallback((): void => {
    setWebState(false);
    setWebOff(true);
  }, []);

  return {
    connectors, activeIds, web, webOff, toggleWeb, setWeb, optOutWeb, agent, setAgent, knowledgeOnly, setKnowledgeOnly,
    knowledgeFiles, setKnowledgeFiles,
    discloseAll, toggle, remove, clear, replace,
  };
}
