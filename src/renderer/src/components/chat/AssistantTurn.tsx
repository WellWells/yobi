import React, { useCallback, useMemo, useState } from 'react';
import { ActionIcon, Box, Group, Text, Tooltip } from '@mantine/core';
import { Check, Copy, FileText, Image, Pencil, X } from 'lucide-react';
import type { TurnMeta } from '../../../../shared/conversationDoc';
import { readStepTitle, readTurnButtons, readTurnFiles, readTurnMedia, readTurnPlace, readTurnXPost, revealTargets } from '../../../../shared/conversationDoc';
import { placeButtonLine } from '../../../../shared/placeLine';
import { isAccountLink, parseXMediaInput } from '../../../../shared/xMedia';
import { TurnImageTools } from './TurnImageTools';
import { TurnMedia } from './TurnMedia';
import { TurnPickTiles } from './TurnPickTiles';
import { PostCardView } from './postCard/PostCardView';
import { readPostCard } from '../../../../shared/postCard';
import { TurnCharts } from '../stockChart/TurnCharts';
import { TurnWidgets } from '../widgets/TurnWidgets';
import { standsForAnswer } from '../../../../shared/widgets/place';
import { widgetsOf } from '../../../../shared/widgets/turnWidgets';
import { chartsToCapture } from '../../store/chartStore';
import type { CaptureFormat, CaptureTurn } from '../../../../shared/types';
import { useAgentRunStore, type AgentChoicePick } from '../../store/useAgentRunStore';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { positiveCount } from '../../utils/conversationInfo';
import { fileButton } from '../../utils/deviceFiles';
import { isWebClient } from '../../utils/webClient';
import { AppButton } from '../AppButton';
import { TurnHeader } from './TurnHeader';
import { MessageMarkdown } from './MessageMarkdown';
import { DownloadToolsLink } from '../ytdl/DownloadToolsLink';
import { TurnTrace } from './TurnTrace';
import { MemoryNotes } from './MemoryNotes';
import { ProviderSwitchNote } from './ProviderSwitchNote';
import { AnswerEditor } from './AnswerEditor';
import { undoAnswerEdit } from './answerEditActions';
import { draftKey, useAnswerEditStore } from '../../store/answerEditStore';
import styles from './AssistantTurn.module.css';
import { READING_TEXT_STYLE } from '../../styles/readingText';
import { TranslationBlock } from './translate/TranslationBlock';
import { TurnTranslateControls } from './translate/TurnTranslateControls';
import { useTurnTranslation } from './translate/useTurnTranslation';

const CAPTURE_ACTIONS = [
  { format: 'png' as CaptureFormat, labelKey: 'chat.copyAsPng', Icon: Image },
  { format: 'pdf' as CaptureFormat, labelKey: 'chat.copyAsPdf', Icon: FileText },
];

interface AssistantTurnProps {
  response: string;
  meta: TurnMeta;
  formattedTime: string | null;
  t: (key: string) => string;
  turnIndex?: number;
  onCaptureAs?: (format: CaptureFormat, turn: CaptureTurn) => Promise<boolean>;
  onChoose?: (pick: AgentChoicePick) => void;
  editPath?: string;
  editLocked?: boolean;
  turnCount?: number;
  editedLabel?: string | null;
  editUnsent?: boolean;
  translatePath?: string;
  onTurnButton?: (commandLine: string, originals?: string[]) => void;
  onAnalyzeXPost?: (link: string) => void;
  onPlaceButton?: (line: string) => void;
  onAskStock?: (question: string) => void;
}

const TurnButton: React.FC<{ onClick: () => void; children: React.ReactNode }> = ({ onClick, children }) => (
  <AppButton
    variant="light"
    size="compact-sm"
    h="auto"
    py={4}
    styles={{ label: { whiteSpace: 'normal', textAlign: 'left', lineHeight: 1.5 } }}
    onClick={onClick}
  >
    {children}
  </AppButton>
);

export const AssistantTurn = React.memo<AssistantTurnProps>(({
  response, meta, formattedTime, t, turnIndex, onCaptureAs, onChoose,
  editPath, editLocked = false, turnCount = 0, editedLabel = null, editUnsent = false, translatePath,
  onTurnButton, onAnalyzeXPost, onPlaceButton, onAskStock,
}) => {
  const lyrics = typeof meta.lyrics === 'string' ? meta.lyrics : '';
  const visibleResponse = lyrics || response;
  const turnButtons = onTurnButton ? readTurnButtons(meta) : [];
  const pictureButtons = turnButtons.filter((button) => button.p);
  const flowButtons = turnButtons.filter((button) => !button.p);
  const xPost = onAnalyzeXPost ? readTurnXPost(meta) : null;
  const xPostInput = xPost ? parseXMediaInput(xPost) : null;
  const xPostIsAccount = xPostInput ? isAccountLink(xPostInput) : false;
  const widgets = useMemo(() => widgetsOf(meta), [meta]);
  const placeShown = widgets.find((widget) => widget.k === 'place');
  const place = useMemo(() => (onPlaceButton ? readTurnPlace(meta) : null), [meta, onPlaceButton]);
  const analyzePlace = useMemo(() => (
    place?.actions.includes('analyze') ? () => onPlaceButton?.(placeButtonLine(place.link, 'analyze')) : undefined
  ), [place, onPlaceButton]);
  const placeActions = place?.actions.filter((action) => !placeShown || (action === 'photos' && placeShown.photos.length === 0)) ?? [];
  const saidAbove = placeShown !== undefined && standsForAnswer(widgets, response);
  const postCard = readPostCard(meta.pc, response)?.card ?? null;
  const savedFiles = readTurnFiles(meta);
  const saved = fileButton();
  const SavedIcon = saved.icon;
  const shownMedia = [...readTurnMedia(meta).filter((file) => !placeShown?.photos.includes(file)), ...savedFiles];
  const translationPath = translatePath ?? editPath ?? '';
  const translation = useTurnTranslation(translationPath, turnIndex ?? -1, meta, visibleResponse);
  const [translateMenuOpen, setTranslateMenuOpen] = useState(false);
  const editKey = !lyrics && editPath && turnIndex !== undefined ? draftKey(editPath, turnIndex) : null;
  const editable = editKey !== null;
  const editing = useAnswerEditStore((s) => editKey !== null && Boolean(s.drafts[editKey]));
  const justSaved = useAnswerEditStore((s) => {
    const saved = s.saved;
    return editable && saved !== null
      && saved.path === editPath && saved.turnIndex === turnIndex && saved.turnCount === turnCount;
  });
  const startEdit = useAnswerEditStore((s) => s.start);
  const dismissSaved = useAnswerEditStore((s) => s.setSaved);
  const { copied, copy } = useCopyFeedback();
  const [capturing, setCapturing] = useState<CaptureFormat | null>(null);
  const [captured, setCaptured] = useState<CaptureFormat | null>(null);
  const awaiting = useAgentRunStore((state) => Boolean(meta.r) && state.pendingQuestion?.runId === meta.r);
  const runId = meta.r;
  const choices = awaiting && onChoose && runId ? meta.ch ?? [] : [];

  const editBlockedReason = editLocked
    ? t('chat.edit.lockedSending')
    : awaiting ? t('chat.edit.lockedQuestion')
      : translation.busy ? t('chat.edit.lockedTranslating') : null;

  const handleCopy = useCallback((): void => {
    void copy(visibleResponse);
  }, [copy, visibleResponse]);

  const handleCaptureAs = useCallback((format: CaptureFormat): void => {
    if (!onCaptureAs || capturing) return;
    setCapturing(format);
    void onCaptureAs(format, {
      prompt: '',
      response: visibleResponse,
      provider: meta.p ?? '',
      timestamp: formattedTime ?? '',
      ...chartsToCapture(meta),
    }).then((ok) => {
      setCapturing(null);
      if (!ok) return;
      setCaptured(format);
      window.setTimeout(() => setCaptured(null), 1_600);
    });
  }, [onCaptureAs, capturing, visibleResponse, meta, formattedTime]);

  return (
    <Box className={styles.turn} data-turn-index={turnIndex} data-lyrics={lyrics ? true : undefined}>
      <TurnHeader
        meta={meta}
        formattedTime={formattedTime}
        awaiting={awaiting}
        editedLabel={editedLabel}
        editUnsent={editUnsent}
        t={t}
      />
      <ProviderSwitchNote meta={meta} t={t} />
      {}
      {meta.r && translatePath !== '' && (
        <TurnTrace
          key={meta.r}
          runId={meta.r}
          title={readStepTitle(meta) ?? t('chat.trace.toggle')}
          durationMs={positiveCount(meta.d) || undefined}
          t={t}
        />
      )}

      {editing && editPath && turnIndex !== undefined ? (
        <AnswerEditor
          path={editPath}
          turnIndex={turnIndex}
          response={response}
          turnCount={turnCount}
          editedAt={typeof meta.ed === 'string' ? meta.ed : null}
          locked={editLocked}
          t={t}
        />
      ) : (
        <>
        {postCard && <PostCardView card={postCard} t={t} />}
        <TurnCharts meta={meta} onAsk={onAskStock} t={t} />
        <TurnWidgets meta={meta} t={t} onAnalyzePlace={analyzePlace} onAsk={onAskStock} />
        <Box
          className="md-content md-response"
          data-find-scope
          data-post-card={postCard ? '' : undefined}
          data-said-above={saidAbove ? '' : undefined}
          style={{ ...READING_TEXT_STYLE, color: 'var(--text-primary)' }}
        >
          {lyrics ? <Box style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{lyrics}</Box> : <MessageMarkdown citationChips>{response}</MessageMarkdown>}
        </Box>
        </>
      )}
      {}
      {!editing && turnIndex !== undefined && <Box data-rewrite-slot={turnIndex} />}
      {!editing && turnIndex !== undefined && (
        <TranslationBlock
          path={translationPath}
          turnIndex={turnIndex}
          response={visibleResponse}
          lyrics={Boolean(lyrics)}
          translation={translation.translation}
          outdated={translation.outdated}
          job={translation.job}
          replace={editable ? {
            turnCount,
            editedAt: typeof meta.ed === 'string' ? meta.ed : null,
            blocked: editBlockedReason,
          } : null}
          t={t}
        />
      )}

      {}
      {}
      {justSaved && !editing && !editLocked && !translation.busy && (
        <Group gap={6} mt={8}>
          <Check size={14} color="var(--success-text)" />
          <Text fz="var(--font-size-sm)" c="var(--text-secondary)">{t('chat.edit.saved')}</Text>
          <AppButton size="compact-xs" variant="subtle" onClick={() => { void undoAnswerEdit(response); }}>
            {t('chat.edit.undo')}
          </AppButton>
          <ActionIcon
            variant="subtle"
            size="sm"
            c="dimmed"
            aria-label={t('chat.edit.dismissSaved')}
            onClick={() => dismissSaved(null)}
          >
            <X size={12} />
          </ActionIcon>
        </Group>
      )}

      {meta.mem && <MemoryNotes raw={meta.mem} t={t} />}

      {choices.length > 0 && (
        <Group gap={6} mt={10} wrap="wrap">
          {choices.map((choice) => (
            <TurnButton key={choice} onClick={() => { if (runId) onChoose?.({ runId, text: choice }); }}>{choice}</TurnButton>
          ))}
        </Group>
      )}

      {shownMedia.length > 0 && <TurnMedia files={shownMedia} />}
      {onTurnButton && <TurnImageTools meta={meta} onReply={onTurnButton} t={t} />}

      {pictureButtons.length > 0 && onTurnButton && <TurnPickTiles buttons={pictureButtons} onPress={onTurnButton} />}

      {(flowButtons.length > 0 || xPost || placeActions.length > 0) && (
        <Group gap={6} mt={10} wrap="wrap">
          {flowButtons.map((button) => (
            <TurnButton key={button.i} onClick={() => onTurnButton?.(button.i)}>{button.l}</TurnButton>
          ))}
          {xPost && (
            <TurnButton onClick={() => onAnalyzeXPost?.(xPost)}>{t(xPostIsAccount ? 'x.analyze.account' : 'x.analyze.button')}</TurnButton>
          )}
          {place && placeActions.map((action) => (
            <TurnButton key={action} onClick={() => onPlaceButton?.(placeButtonLine(place.link, action))}>
              {t(action === 'analyze' ? 'placeCard.analyze' : 'placeCard.photos')}
            </TurnButton>
          ))}
        </Group>
      )}

      {meta.dt === 1 && <DownloadToolsLink t={t} mt={10} />}

      {savedFiles.length > 0 && (meta.c !== 'image' || !onTurnButton) && (
        <Group gap={6} mt={10} wrap="wrap">
          {(isWebClient() ? savedFiles : revealTargets(savedFiles)).map((file) => (
            <AppButton
              key={file}
              variant="light"
              size="compact-sm"
              leftSection={<SavedIcon size={14} />}
              onClick={() => saved.run(file)}
            >
              {isWebClient() ? file.split(/[\\/]/).pop() : t(saved.labelKey)}
            </AppButton>
          ))}
        </Group>
      )}

      {!editing && (
      <Group
        gap={4}
        mt={6}
        className={styles.actions}
        data-turn-actions=""
        data-copied={copied || capturing !== null || captured !== null || translateMenuOpen || undefined}
      >
        <Tooltip label={copied ? t('chat.copied') : t('chat.copy')} position="bottom">
          <ActionIcon
            variant="subtle"
            size="sm"
            c="dimmed"
            aria-label={t('chat.copy')}
            onClick={handleCopy}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </ActionIcon>
        </Tooltip>
        {editable && (
          <Tooltip label={editBlockedReason ?? t('chat.edit.action')} position="bottom">
            <ActionIcon
              variant="subtle"
              size="sm"
              c="dimmed"
              aria-label={t('chat.edit.action')}
              data-disabled={editBlockedReason !== null || undefined}
              onClick={() => {
                if (editBlockedReason === null && editPath && turnIndex !== undefined) startEdit(editPath, turnIndex, response);
              }}
            >
              <Pencil size={14} />
            </ActionIcon>
          </Tooltip>
        )}
        {turnIndex !== undefined && visibleResponse.trim() && (
          <TurnTranslateControls
            path={translationPath}
            turnIndex={turnIndex}
            response={visibleResponse}
            lyrics={Boolean(lyrics)}
            command={meta.c}
            translated={translation.translation !== null && !translation.outdated}
            busy={translation.busy}
            onMenuOpenChange={setTranslateMenuOpen}
            t={t}
          />
        )}
        {onCaptureAs && CAPTURE_ACTIONS.map(({ format, labelKey, Icon }) => (
          <Tooltip key={format} label={captured === format ? t('chat.copied') : t(labelKey)} position="bottom">
            <ActionIcon
              variant="subtle"
              size="sm"
              c="dimmed"
              aria-label={t(labelKey)}
              disabled={capturing !== null}
              loading={capturing === format}
              onClick={() => handleCaptureAs(format)}
            >
              {captured === format ? <Check size={14} /> : <Icon size={14} />}
            </ActionIcon>
          </Tooltip>
        ))}
      </Group>
      )}
    </Box>
  );
});
