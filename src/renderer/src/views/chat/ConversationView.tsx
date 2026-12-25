import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { Box, Flex, Group, Stack } from '@mantine/core';
import { useShallow } from 'zustand/react/shallow';
import { isFailedTurn, readTurnAttachments, readTurnFailure } from '../../../../shared/conversationDoc';
import type { ConversationDoc } from '../../../../shared/conversationDoc';
import type { CaptureFormat, CaptureTurn } from '../../../../shared/types';
import { sumTurnUsage } from '../../../../shared/tokenEstimate';
import { editedAt, unsentEditedTurns } from '../../../../shared/editedReplies';
import { NEW_CONVERSATION_KEY, useAppStore, type PendingTurn } from '../../store/appStore';
import { runHeldOpen, useAgentRunStore, type AgentChoicePick } from '../../store/useAgentRunStore';
import { useI18nStore } from '../../store/i18nStore';
import { useConversationMoves } from '../../store/conversationMoves';
import { movedPathFor } from '../../../../shared/conversationMove';
import { useFormatTime } from '../../hooks/useFormatTime';
import { useLayoutMode } from '../../hooks/useLayoutMode';
import { scrollMoveFor, useStickToBottom, type ScrollSnapshot } from '../../hooks/useStickToBottom';
import { UserBubble, type PromptEditSubmit } from '../../components/chat/UserBubble';
import { AssistantTurn } from '../../components/chat/AssistantTurn';
import { PendingTurnBubble } from '../../components/chat/PendingTurnBubble';
import { FailedTurnNotice } from '../../components/chat/FailedTurnNotice';
import { DownloadToolsLink } from '../../components/ytdl/DownloadToolsLink';
import type { FailedTurnRetry } from '../../utils/failedTurnRetry';
import { AgentConfirmInline } from '../../components/chat/AgentConfirmInline';
import { ShellBubble } from '../../components/chat/ShellBubble';
import { parseShellTurnPrompt, readTurnShell } from '../../../../shared/shellBang';
import { TokenUsageLabel } from '../../components/chat/TokenUsageLabel';
import { ConversationTitle } from '../../components/chat/ConversationTitle';
import type { HeaderTitleEditProps } from '../../components/chat/HeaderTitleField';
import { readingMaxWidth, useReadingStore } from '../../store/readingStore';
import { useConversationFindStore } from '../../store/conversationFindStore';
import { useDeferredTurns } from './useDeferredTurns';
import { fillTemplate } from '../../../../shared/fillTemplate';

const MAX_WIDTH = 720;
const SIDE_QUESTION_WIDTH = '34%';
const SIDE_STICKY_TOP = 16;
const SIDE_MAX_WIDTH = 1160;

interface ConversationViewProps {
  conversation: ConversationDoc;
  conversationPath: string;
  onCaptureTurnAs?: (format: CaptureFormat, turn: CaptureTurn) => Promise<boolean>;
  onChooseAnswer?: (pick: AgentChoicePick) => void;
  onTurnButton?: (commandLine: string, originals?: string[]) => void;
  onAnalyzeXPost?: (link: string) => void;
  onPlaceButton?: (line: string) => void;
  onAskStock?: (question: string) => void;
  titleEdit?: HeaderTitleEditProps;
  onEditPrompt?: (edit: PromptEditSubmit) => Promise<boolean>;
  onRetryFailed?: (retry: FailedTurnRetry) => void;
  readOnly?: boolean;
}

function ConversationViewInner({ conversation, conversationPath, onCaptureTurnAs, onChooseAnswer, onTurnButton, onAnalyzeXPost, onPlaceButton, onAskStock, titleEdit, onEditPrompt, onRetryFailed, readOnly = false }: ConversationViewProps) {
  const t = useI18nStore((s) => s.t);
  const formatTime = useFormatTime();
  const markdownZoom = useAppStore((state) => state.markdownZoom);
  const layoutMode = useLayoutMode();
  const showTokenUsage = useAppStore((state) => state.showTokenUsage);
  const fullWidth = useReadingStore((state) => state.prefs.fullWidth);
  const pending = useAppStore(
    useShallow((state): PendingTurn[] => state.pendingTurns[conversationPath] ?? []),
  );
  const zoomStyle = markdownZoom === 100 ? undefined : { zoom: markdownZoom / 100 };

  const turnCount = conversation.turns.length;
  const pendingCount = pending.length;
  const sideBySide = layoutMode === 'side-by-side' && turnCount > 0;
  const findOpen = useConversationFindStore((s) => s.open);
  const firstDrawn = useDeferredTurns(conversationPath, turnCount, findOpen);
  const visibleTurns = firstDrawn === 0 ? conversation.turns : conversation.turns.slice(firstDrawn);

  const turnMetas = useMemo(
    () => conversation.turns.map((turn) => {
      const provider = turn.meta.p ?? conversation.provider ?? undefined;
      return provider === turn.meta.p ? turn.meta : { ...turn.meta, p: provider };
    }),
    [conversation.turns, conversation.provider],
  );
  const shellTurns = useMemo(
    () => conversation.turns.map((turn) => {
      const shell = readTurnShell(turn.meta);
      const record = shell ? parseShellTurnPrompt(turn.prompt) : null;
      return shell && record ? { shell, ...record } : null;
    }),
    [conversation.turns],
  );
  const shellBubble = (index: number, bare: boolean): React.ReactNode => {
    const entry = shellTurns[index];
    if (!entry) return null;
    return (
      <ShellBubble
        command={entry.command}
        output={entry.output}
        shellLabel={entry.shell.s}
        folder={entry.shell.w}
        exitCode={entry.shell.x}
        stopped={entry.shell.k === 1}
        bare={bare}
        t={t}
      />
    );
  };

  const editPath = !readOnly && conversationPath && conversationPath !== NEW_CONVERSATION_KEY ? conversationPath : undefined;
  const turnIndexFor = (index: number): number | undefined => (readOnly ? undefined : index);
  const unsentEdits = useMemo(() => new Set(unsentEditedTurns(conversation.turns)), [conversation.turns]);
  const editPropsFor = (index: number) => {
    const edited = editedAt(conversation.turns[index]);
    return {
      editPath,
      editLocked: pendingCount > 0,
      turnCount,
      editedLabel: edited ? formatTime(edited) || null : null,
      editUnsent: unsentEdits.has(index),
      translatePath: conversationPath,
    };
  };

  const questionWaiting = useAgentRunStore((state) => Boolean(conversationPath)
    && state.pendingQuestion?.conversationPath === conversationPath);
  const promptEditBlocked = pendingCount > 0
    ? t('chat.edit.lockedSending')
    : questionWaiting ? t('chat.edit.lockedQuestion') : null;
  const questionBubble = (index: number, bare: boolean): React.ReactNode => {
    const turn = conversation.turns[index];
    return shellBubble(index, bare) ?? (
      <UserBubble
        prompt={turn.prompt}
        t={t}
        attachments={turn.meta.a}
        attachmentFiles={turn.meta.af}
        turnIndex={turnIndexFor(index)}
        bare={bare}
        {...(onEditPrompt && editPath ? { onEditPrompt, editBlockedReason: promptEditBlocked } : {})}
      />
    );
  };

  const failures = useMemo(
    () => conversation.turns.map((turn) => (isFailedTurn(turn) ? readTurnFailure(turn.meta) : null)),
    [conversation.turns],
  );
  const retryBlocked = pendingCount > 0
    ? t('chat.failed.lockedSending')
    : questionWaiting ? t('chat.failed.lockedQuestion') : null;
  const failureNotice = (index: number): React.ReactNode => {
    const reason = failures[index];
    if (reason === null || reason === undefined) return null;
    const { prompt, meta } = conversation.turns[index];
    const retry = (): void => onRetryFailed?.({
      turnIndex: index,
      prompt,
      attachments: readTurnAttachments({ a: meta.a, af: meta.af }).flatMap((item) => (item.path ? [item.path] : [])),
      ...(typeof meta.r === 'string' && meta.r ? { runId: meta.r } : {}),
      ...(typeof meta.c === 'string' && meta.c ? { command: meta.c } : {}),
    });
    return (
      <FailedTurnNotice
        error={reason}
        t={t}
        blockedReason={retryBlocked}
        {...(meta.dt === 1 ? { action: <DownloadToolsLink t={t} /> } : {})}
        {...(onRetryFailed && editPath ? { onRetry: retry } : {})}
      />
    );
  };
  const retriedRuns = new Set(pending.flatMap((turn) => (turn.runId ? [turn.runId] : [])));
  const beingRetried = (index: number): boolean => {
    const run = conversation.turns[index].meta.r;
    return failures[index] !== null && typeof run === 'string' && retriedRuns.has(run);
  };

  const contentRef = useRef<HTMLDivElement>(null);
  const { follow, jump } = useStickToBottom(contentRef, sideBySide ? 'side' : 'stacked');
  const seenRef = useRef<ScrollSnapshot | null>(null);
  useLayoutEffect(() => {
    const next = { path: conversationPath, turns: turnCount, pending: pendingCount };
    const move = scrollMoveFor(seenRef.current, next, runHeldOpen(conversation.turns.at(-1)?.meta.r));
    seenRef.current = next;
    if (move === 'jump') jump();
    else if (move === 'follow') follow();
  }, [conversationPath, conversation.turns, turnCount, pendingCount, follow, jump]);

  useConversationMoves((moves) => {
    const scrolledTo = movedPathFor(moves, seenRef.current?.path);
    if (seenRef.current && scrolledTo) seenRef.current = { ...seenRef.current, path: scrolledTo };
  });

  const totalUsage = showTokenUsage ? sumTurnUsage(conversation.turns) : null;

  const title = conversation.title ? (
    <Group gap={10} align="flex-start" wrap="nowrap">
      <Stack gap={4} flex={1} miw={0}>
        <ConversationTitle title={conversation.title} edit={titleEdit} t={t} />
        {totalUsage && (
          <Group gap={0}>
            <TokenUsageLabel
              usage={totalUsage}
              labelKey="chat.tokens.conversationTotal"
              t={t}
              detail={totalUsage.countedTurns < turnCount
                ? fillTemplate(t('chat.tokens.partialTurns'), { counted: String(totalUsage.countedTurns), total: String(turnCount) })
                : undefined}
            />
          </Group>
        )}
      </Stack>
    </Group>
  ) : null;

  const pendingBubbles = pending.map((turn) => (
    <React.Fragment key={turn.sendId}>
      <PendingTurnBubble turn={turn} t={t} />
      {turn.runId ? <AgentConfirmInline runId={turn.runId} /> : null}
    </React.Fragment>
  ));

  if (sideBySide) {
    return (
      <Box ref={contentRef} style={zoomStyle}>
        <Stack gap={0} w="100%" maw={readingMaxWidth(fullWidth, SIDE_MAX_WIDTH)} mx="auto" px={24} py={20}>
          {title}
          {visibleTurns.map((turn, offset) => {
            const index = firstDrawn + offset;
            if (beingRetried(index)) return null;
            return (
            <Flex
              key={`turn-${index}`}
              align="stretch"
              wrap="nowrap"
              style={{ borderTop: index > 0 ? '1px solid var(--border)' : undefined }}
            >
              <Box
                style={{
                  width: SIDE_QUESTION_WIDTH,
                  minWidth: 200,
                  flexShrink: 0,
                  alignSelf: 'flex-start',
                  position: 'sticky',
                  top: SIDE_STICKY_TOP,
                  paddingRight: 20,
                  paddingTop: 20,
                  paddingBottom: 20,
                }}
              >
                {questionBubble(index, true)}
              </Box>
              <Box style={{ flex: 1, minWidth: 0, borderLeft: '1px solid var(--border)', padding: '20px 4px 20px 20px' }}>
                {turn.response ? (
                  <AssistantTurn
                    response={turn.response}
                    meta={turnMetas[index]}
                    formattedTime={formatTime(turn.meta.t ?? conversation.time ?? '') || null}
                    t={t}
                    turnIndex={turnIndexFor(index)}
                    onCaptureAs={onCaptureTurnAs}
                    onChoose={onChooseAnswer}
                    onTurnButton={onTurnButton}
                    onAnalyzeXPost={onAnalyzeXPost}
                    onPlaceButton={onPlaceButton}
                    onAskStock={onAskStock}
                    {...editPropsFor(index)}
                  />
                ) : failureNotice(index)}
              </Box>
            </Flex>
            );
          })}
          {pendingBubbles.length > 0 && <Stack gap={20} pt={20}>{pendingBubbles}</Stack>}
        </Stack>
      </Box>
    );
  }

  return (
    <Box ref={contentRef} style={{ minHeight: '100%', overflow: 'hidden' }}>
      <Box style={zoomStyle}>
        <Stack gap={28} w="100%" maw={readingMaxWidth(fullWidth, MAX_WIDTH)} mx="auto" px={28} py={20}>
          {title}

          {visibleTurns.map((turn, offset) => {
            const index = firstDrawn + offset;
            if (beingRetried(index)) return null;
            return (
            <Stack
              gap={20}
              key={`turn-${index}`}
            >
              {questionBubble(index, false)}
              {turn.response
                ? (
                  <AssistantTurn
                    response={turn.response}
                    meta={turnMetas[index]}
                    formattedTime={formatTime(turn.meta.t ?? conversation.time ?? '') || null}
                    t={t}
                    turnIndex={turnIndexFor(index)}
                    onCaptureAs={onCaptureTurnAs}
                    onChoose={onChooseAnswer}
                    onTurnButton={onTurnButton}
                    onAnalyzeXPost={onAnalyzeXPost}
                    onPlaceButton={onPlaceButton}
                    onAskStock={onAskStock}
                    {...editPropsFor(index)}
                  />
                )
                : failureNotice(index)}
            </Stack>
            );
          })}

          {pendingBubbles}
        </Stack>
      </Box>
    </Box>
  );
}

export const ConversationView = React.memo(ConversationViewInner);
