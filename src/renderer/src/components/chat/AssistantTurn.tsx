import React, { useCallback, useState } from 'react';
import { ActionIcon, Badge, Box, Group, Text, Tooltip } from '@mantine/core';
import { Check, Copy, FileText, FolderOpen, Image, Pencil, X } from 'lucide-react';
import type { TurnMeta } from '../../../../shared/conversationDoc';
import { readStepTitle, readTurnButtons, readTurnFiles, readTurnMedia, readTurnPlace, readTurnXPost, revealTargets } from '../../../../shared/conversationDoc';
import { placeButtonLine } from '../../../../shared/placeLine';
import { isUntypedBuiltinCommand } from '../../../../shared/imageRequest';
import { isAccountLink, parseXMediaInput } from '../../../../shared/xMedia';
import { TurnMedia } from './TurnMedia';
import { TurnPickTiles } from './TurnPickTiles';
import { PostCardView } from './postCard/PostCardView';
import { readPostCard } from '../../../../shared/postCard';
import type { CaptureFormat, CaptureTurn } from '../../../../shared/types';
import { usageFromMeta } from '../../../../shared/tokenEstimate';
import { useAppStore } from '../../store/appStore';
import { useAgentRunStore, type AgentChoicePick } from '../../store/useAgentRunStore';
import { fileApi } from '../../api/electronApi';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { positiveCount } from '../../utils/conversationInfo';
import { isMac } from '../../utils/keyLabels';
import { AppButton } from '../AppButton';
import { TokenUsageLabel } from './TokenUsageLabel';
import { chatModeLabelKeyForCommand } from '../../config/chatModes';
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
import { fillTemplate } from '../../../../shared/fillTemplate';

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
  onTurnButton?: (commandLine: string) => void;
  onAnalyzeXPost?: (link: string) => void;
  onPlaceButton?: (line: string) => void;
}

export const AssistantTurn = React.memo<AssistantTurnProps>(({
  response, meta, formattedTime, t, turnIndex, onCaptureAs, onChoose,
  editPath, editLocked = false, turnCount = 0, editedLabel = null, editUnsent = false, translatePath,
  onTurnButton, onAnalyzeXPost, onPlaceButton,
}) => {
  const lyrics = typeof meta.lyrics === 'string' ? meta.lyrics : '';
  const visibleResponse = lyrics || response;
  const turnButtons = onTurnButton ? readTurnButtons(meta) : [];
  const pictureButtons = turnButtons.filter((button) => button.p);
  const flowButtons = turnButtons.filter((button) => !button.p);
  const xPost = onAnalyzeXPost ? readTurnXPost(meta) : null;
  const xPostInput = xPost ? parseXMediaInput(xPost) : null;
  const xPostIsAccount = xPostInput ? isAccountLink(xPostInput) : false;
  const place = onPlaceButton ? readTurnPlace(meta) : null;
  const postCard = readPostCard(meta.pc, response)?.card ?? null;
  const savedFiles = readTurnFiles(meta);
  const shownMedia = [...readTurnMedia(meta), ...savedFiles];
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
  const showTokenUsage = useAppStore((state) => state.showTokenUsage);
  const awaiting = useAgentRunStore((state) => Boolean(meta.r) && state.pendingQuestion?.runId === meta.r);
  const runId = meta.r;
  const choices = awaiting && onChoose && runId ? meta.ch ?? [] : [];

  const editBlockedReason = editLocked
    ? t('chat.edit.lockedSending')
    : awaiting ? t('chat.edit.lockedQuestion')
      : translation.busy ? t('chat.edit.lockedTranslating') : null;

  const commandLabel = meta.c && !isUntypedBuiltinCommand(meta.c)
    ? (() => {
      const labelKey = chatModeLabelKeyForCommand(meta.c);
      return labelKey ? t(labelKey) : `/${meta.c}`;
    })()
    : null;

  const usage = usageFromMeta(meta);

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
    }).then((ok) => {
      setCapturing(null);
      if (!ok) return;
      setCaptured(format);
      window.setTimeout(() => setCaptured(null), 1_600);
    });
  }, [onCaptureAs, capturing, visibleResponse, meta.p, formattedTime]);

  return (
    <Box className={styles.turn} data-turn-index={turnIndex} data-lyrics={lyrics ? true : undefined}>
      <Group gap={8} mb={6} align="center">
        {meta.p && (
          <Text fz="var(--font-size-sm)" fw={600} c="var(--text-secondary)">
            {meta.p}
          </Text>
        )}
        {formattedTime && (
          <Text fz="var(--font-size-sm)" c="dimmed">
            {formattedTime}
          </Text>
        )}
        {commandLabel && (
          <Badge variant="light" size="sm">
            {commandLabel}
          </Badge>
        )}
        {awaiting && (
          <Badge variant="light" size="sm">
            {t('agent.question.waiting')}
          </Badge>
        )}
        {meta.fb === 1 && (
          <Badge variant="light" size="sm">
            {t('chat.context.degraded')}
          </Badge>
        )}
        {typeof meta.summarized === 'number' && meta.summarized > 0 && (
          <Badge variant="light" size="sm">
            {fillTemplate(t('chat.context.summarized'), { count: String(meta.summarized) })}
          </Badge>
        )}
        {typeof meta.dropped === 'number' && meta.dropped > 0 && (
          <Badge variant="light" size="sm">
            {fillTemplate(t('chat.context.dropped'), { count: String(meta.dropped) })}
          </Badge>
        )}
        {editedLabel && (
          <Tooltip
            multiline
            maw={300}
            position="bottom"
            label={(
              <>
                <Text fz="inherit">{fillTemplate(t('chat.edit.badgeTooltip'), { time: editedLabel })}</Text>
                <Text fz="inherit">{editUnsent ? t('chat.edit.badgeUnsent') : t('chat.edit.badgeSent')}</Text>
              </>
            )}
          >
            <Badge variant="light" size="sm" leftSection={<Pencil size={10} />}>
              {t('chat.edit.badge')}
            </Badge>
          </Tooltip>
        )}
        {usage && showTokenUsage && (
          <TokenUsageLabel usage={usage} labelKey="chat.tokens.label" t={t} />
        )}
      </Group>
      <ProviderSwitchNote meta={meta} t={t} />
      {meta.r && (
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
        <Box
          className="md-content md-response"
          data-find-scope
          data-post-card={postCard ? '' : undefined}
          style={{ ...READING_TEXT_STYLE, lineHeight: 1.75, color: 'var(--text-primary)' }}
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
            <AppButton
              key={choice}
              variant="light"
              size="compact-sm"
              h="auto"
              py={4}
              styles={{ label: { whiteSpace: 'normal', textAlign: 'left', lineHeight: 1.5 } }}
              onClick={() => { if (runId) onChoose?.({ runId, text: choice }); }}
            >
              {choice}
            </AppButton>
          ))}
        </Group>
      )}

      {shownMedia.length > 0 && <TurnMedia files={shownMedia} />}

      {pictureButtons.length > 0 && onTurnButton && <TurnPickTiles buttons={pictureButtons} onPress={onTurnButton} />}

      {(flowButtons.length > 0 || xPost || place) && (
        <Group gap={6} mt={10} wrap="wrap">
          {flowButtons.map((button) => (
            <AppButton
              key={button.i}
              variant="light"
              size="compact-sm"
              h="auto"
              py={4}
              styles={{ label: { whiteSpace: 'normal', textAlign: 'left', lineHeight: 1.5 } }}
              onClick={() => onTurnButton?.(button.i)}
            >
              {button.l}
            </AppButton>
          ))}
          {xPost && (
            <AppButton variant="light" size="compact-sm" onClick={() => onAnalyzeXPost?.(xPost)}>
              {t(xPostIsAccount ? 'x.analyze.account' : 'x.analyze.button')}
            </AppButton>
          )}
          {place?.actions.map((action) => (
            <AppButton key={action} variant="light" size="compact-sm" onClick={() => onPlaceButton?.(placeButtonLine(place.link, action))}>
              {t(action === 'analyze' ? 'placeCard.analyze' : 'placeCard.photos')}
            </AppButton>
          ))}
        </Group>
      )}

      {meta.dt === 1 && <DownloadToolsLink t={t} mt={10} />}

      {savedFiles.length > 0 && (
        <Group gap={6} mt={10} wrap="wrap">
          {revealTargets(savedFiles).map((file) => (
            <AppButton
              key={file}
              variant="light"
              size="compact-sm"
              leftSection={<FolderOpen size={14} />}
              onClick={() => { void fileApi.showInFolder(file); }}
            >
              {t(isMac ? 'context.showInFolder.mac' : 'context.showInFolder')}
            </AppButton>
          ))}
        </Group>
      )}

      {!editing && (
      <Group
        gap={4}
        mt={6}
        className={styles.actions}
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
