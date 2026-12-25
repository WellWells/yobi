import { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/appStore';
import { useConversationMoves } from '../store/conversationMoves';
import { useMcpStore } from '../store/useMcpStore';
import { useKnowledgeStore } from '../store/useKnowledgeStore';
import { KB_CONNECTOR_PREFIX, kbConnectorId, readKnowledgeFileScope } from '../../../shared/knowledgeBase';
import type { KnowledgeFileScope } from '../../../shared/knowledgeBase';
import { movedPathFor } from '../../../shared/conversationMove';
import { agentApi } from '../api/electronApi';
import { needComposerLists } from './composerLists';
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

type Choices = [ids: string[], web: boolean | undefined, agent: boolean, knowledgeOnly: boolean, files: KnowledgeFileScope | undefined];

const newChatChoices = new Map<number, Choices>();
const NEW_CHATS_KEPT = 20;

export function writeNewChatChoices(page: number, path: string): void {
  const choices = newChatChoices.get(page);
  if (choices) void agentApi.setConversationConnectors(path, ...choices);
}

export interface ConversationConnectors {
  ready: boolean;
  listsMissing: boolean;
  knowledgeGone: boolean;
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

export function useConversationConnectors(): ConversationConnectors {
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
  const justMade = useAppStore((s) => s.selectedJustMade);
  const page = useAppStore((s) => s.pageId);
  const [owner, setOwner] = useState<{ path: string; written: string }>({ path: '', written: '' });
  const [heldIds, setHeldIds] = useState<readonly string[]>([]);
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
  const activeIds = useMemo<readonly string[]>(
    () => (heldIds.every((id) => knownIds.has(id)) ? heldIds : heldIds.filter((id) => knownIds.has(id))),
    [heldIds, knownIds],
  );
  const serversLoaded = useMcpStore((s) => s.loaded);
  const basesLoaded = useKnowledgeStore((s) => s.loaded);
  const shown = owner.path === selectedPath;
  const listed = heldIds.every((id) => knownIds.has(id) || (isKnowledgeId(id) ? basesLoaded : serversLoaded));
  const ready = shown && listed;
  const listsMissing = shown && !listed;
  useEffect(() => { if (listsMissing) void needComposerLists(); }, [listsMissing, selectedPath]);

  useConversationMoves((moves) => { owner.path = movedPathFor(moves, owner.path) ?? owner.path; });

  useEffect(() => {
    if (owner.path === selectedPath) return;
    if (!selectedPath || (justMade && !owner.path)) {
      setOwner({ path: selectedPath, written: '' });
      return;
    }
    if (!conversationLoaded) return;
    const stored = [...(threadConnectors ?? []), ...(threadKnowledge ?? []).map(kbConnectorId)];
    const storedWeb = threadWeb === true;
    const storedWebOff = threadWeb === false;
    const storedAgent = threadAgent === true;
    const storedOnly = threadKnowledgeOnly === true;
    const storedFiles = storedOnly ? readKnowledgeFileScope(threadKnowledgeFiles, threadKnowledge ?? []) : undefined;
    setOwner({ path: selectedPath, written: scopeKey(stored, storedWeb, storedWebOff, storedAgent, storedOnly, storedFiles) });
    setHeldIds(stored);
    setWebState(storedWeb);
    setWebOff(storedWebOff);
    setAgent(storedAgent);
    setOnlyChosen(storedOnly);
    setChosenFiles(storedFiles);
  }, [owner, selectedPath, justMade, conversationLoaded, threadConnectors, threadKnowledge, threadKnowledgeFiles, threadWeb, threadAgent, threadKnowledgeOnly]);

  const knowledgeOnly = onlyChosen && activeIds.some(isKnowledgeId);
  const knowledgeGone = ready && onlyChosen && !knowledgeOnly && heldIds.some(isKnowledgeId);
  const knowledgeFiles = useMemo(
    () => (knowledgeOnly ? readKnowledgeFileScope(chosenFiles, activeIds.filter(isKnowledgeId).map((id) => id.slice(KB_CONNECTOR_PREFIX.length))) : undefined),
    [knowledgeOnly, chosenFiles, activeIds],
  );

  useEffect(() => {
    if (owner.path !== selectedPath) return;
    const choices: Choices = [[...heldIds], webForRun(web, webOff), agent, onlyChosen, chosenFiles];
    if (!selectedPath) {
      newChatChoices.set(page, choices);
      if (newChatChoices.size > NEW_CHATS_KEPT) newChatChoices.delete(newChatChoices.keys().next().value!);
      return;
    }
    const key = scopeKey(heldIds, web, webOff, agent, onlyChosen, chosenFiles);
    if (owner.written === key) return;
    owner.written = key;
    void agentApi.setConversationConnectors(selectedPath, ...choices);
  }, [owner, page, selectedPath, heldIds, web, webOff, agent, onlyChosen, chosenFiles]);

  const discloseAll = useCallback((ids: readonly string[]): readonly string[] => {
    const additions = [...new Set(ids)].filter((id) => knownIds.has(id) && !activeIds.includes(id));
    if (additions.length === 0) return activeIds;
    if (additions.some((id) => !isKnowledgeId(id))) { setOnlyChosen(false); setChosenFiles(undefined); }
    setHeldIds([...heldIds, ...additions]);
    return [...activeIds, ...additions];
  }, [heldIds, activeIds, knownIds]);

  const remove = useCallback((ids: readonly string[]): readonly string[] => {
    const dropped = new Set(ids);
    const next = activeIds.filter((id) => !dropped.has(id));
    if (next.length === activeIds.length) return activeIds;
    setHeldIds(heldIds.filter((id) => !dropped.has(id)));
    return next;
  }, [heldIds, activeIds]);

  const toggle = useCallback((id: string): readonly string[] => (activeIds.includes(id)
    ? remove([id])
    : discloseAll([id])), [activeIds, remove, discloseAll]);

  const clear = useCallback((): void => {
    setHeldIds([]);
    setOnlyChosen(false);
    setChosenFiles(undefined);
  }, []);
  const replace = useCallback((ids: readonly string[]): void => setHeldIds(ids.filter((id) => knownIds.has(id))), [knownIds]);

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
    ready, listsMissing, knowledgeGone, connectors, activeIds, web, webOff, toggleWeb, setWeb, optOutWeb, agent, setAgent, knowledgeOnly, setKnowledgeOnly,
    knowledgeFiles, setKnowledgeFiles,
    discloseAll, toggle, remove, clear, replace,
  };
}
