import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Group, Loader, Stack, Text } from '@mantine/core';
import { CalendarX, Check, Download, Merge, Pencil, RotateCcw, Scale, Shrink, Sparkles, TriangleExclamationPoint, Undo2 } from 'lucide-react';
import { AppButton } from '../../../components/AppButton';
import { AppModal } from '../../../components/AppModal';
import { AppTextarea } from '../../../components/AppTextarea';
import { StatusLine } from '../../../components/StatusLine';
import { ModelDropdown } from '../../../components/chat/ModelDropdown';
import { userMemoryApi } from '../../../api/electronApi';
import { Z_MODAL, Z_POPOVER } from '../../../config/zLayers';
import { NavItem } from '../components';
import { MemoryCurateCard, cardPickValid } from './MemoryCurateCard';
import type { CardPick } from './MemoryCurateCard';
import { MEMORY_CURATE_PRESETS } from '../../../../../shared/memoryCurate';
import type { MemoryCurateApplyResult, MemoryCurateDirection, MemoryCurateProposal } from '../../../../../shared/memoryCurate';
import type { MemoryImportResult } from '../../../../../shared/memoryTransfer';
import type { UserMemorySnapshot } from '../../../../../shared/userMemory';
import { fillTemplate } from '../../../../../shared/fillTemplate';

type Screen = 'start' | 'running' | 'review' | 'done' | 'failed';

const DIRECTION_ICON: Record<MemoryCurateDirection, React.ReactNode> = {
  all: <Sparkles size={14} />,
  merge: <Merge size={14} />,
  stale: <CalendarX size={14} />,
  rewrite: <Shrink size={14} />,
  conflict: <Scale size={14} />,
  custom: <Pencil size={14} />,
};

interface Props {
  open: boolean;
  focus: string;
  source?: string;
  imported?: MemoryImported | null;
  snapshot: UserMemorySnapshot;
  onApplied?: () => void;
  onClose: () => void;
  t: (key: string) => string;
  locale: string;
}

type Applied = Extract<MemoryCurateApplyResult, { ok: true }>;

export type MemoryImported = Omit<Extract<MemoryImportResult, { ok: true }>, 'ok'>;

const REVIEW_LABELS = {
  tidy: {
    title: 'settings.memory.curate.title',
    running: 'settings.memory.curate.running',
    nothing: 'settings.memory.curate.nothing',
    done: 'settings.memory.curate.done',
  },
  split: {
    title: 'settings.memory.split.title',
    running: 'settings.memory.split.running',
    nothing: 'settings.memory.split.nothing',
    done: 'settings.memory.split.done',
  },
  import: {
    title: 'settings.memory.import.title',
    running: 'settings.memory.split.running',
    nothing: 'settings.memory.import.nothing',
    done: 'settings.memory.import.done',
  },
} as const;

function initialPicks(proposal: MemoryCurateProposal, room?: number): Record<string, CardPick> {
  let left = room ?? Number.POSITIVE_INFINITY;
  return Object.fromEntries(proposal.changes.map((change) => {
    const length = change.text?.length ?? 0;
    const checked = change.sure && length <= left;
    if (checked && room !== undefined) left -= length;
    return [change.key, { checked, ...(change.text !== undefined ? { text: change.text } : {}) }];
  }));
}

export const MemoryCurateModal: React.FC<Props> = ({ open, focus, source = '', imported = null, snapshot, onApplied, onClose, t, locale }) => {
  const importing = imported !== null;
  const splitting = !importing && source.trim() !== '';
  const kind = importing ? 'import' : splitting ? 'split' : 'tidy';
  const label = (key: keyof typeof REVIEW_LABELS.tidy): string => t(REVIEW_LABELS[kind][key]);
  const cardMaxChars = importing ? snapshot.maxChars : snapshot.entryMaxChars;
  const [screen, setScreen] = useState<Screen>('start');
  const [modelUrl, setModelUrl] = useState('');
  const [direction, setDirection] = useState<MemoryCurateDirection>('all');
  const [instruction, setInstruction] = useState('');
  const [feedback, setFeedback] = useState('');
  const [proposal, setProposal] = useState<MemoryCurateProposal | null>(null);
  const [picks, setPicks] = useState<Record<string, CardPick>>({});
  const [error, setError] = useState('');
  const [applied, setApplied] = useState<Applied | null>(null);
  const [undone, setUndone] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const requestSeq = useRef(0);

  const directive = useMemo(() => {
    if (splitting) return '';
    return direction === 'custom'
      ? instruction.trim()
      : MEMORY_CURATE_PRESETS.find((preset) => preset.key === direction)?.instruction ?? '';
  }, [splitting, direction, instruction]);

  const run = useCallback(async (withFeedback: boolean, url: string) => {
    const seq = ++requestSeq.current;
    setScreen('running');
    const result = await userMemoryApi.proposeCuration({
      providerUrl: url,
      instruction: directive,
      ...(splitting ? { text: source } : {}),
      ...(withFeedback ? { feedback } : {}),
    }).catch((err: unknown) => ({ ok: false as const, reason: 'failed' as const, error: err instanceof Error ? err.message : String(err) }));
    if (seq !== requestSeq.current) return;
    if (result.ok) {
      setProposal(result.proposal);
      setPicks(initialPicks(result.proposal));
      setFeedback('');
      setScreen('review');
      return;
    }
    if (result.reason === 'cancelled') {
      setScreen(proposal ? 'review' : 'start');
      return;
    }
    setError(result.reason === 'empty' ? t('settings.memory.empty') : result.error ?? '');
    setScreen('failed');
  }, [directive, splitting, source, feedback, proposal, t]);

  const runRef = useRef(run);
  useEffect(() => { runRef.current = run; });
  const roomRef = useRef(snapshot.maxChars - snapshot.usedChars);
  useEffect(() => { roomRef.current = snapshot.maxChars - snapshot.usedChars; });
  useEffect(() => {
    if (!open) return;
    const opened = ++requestSeq.current;
    setFeedback('');
    setError('');
    setApplied(null);
    setUndone(null);
    if (imported) {
      setProposal(imported.proposal);
      setPicks(initialPicks(imported.proposal, roomRef.current));
      setScreen('review');
      return;
    }
    setScreen(source.trim() ? 'running' : 'start');
    setDirection(focus.trim() ? 'custom' : 'all');
    setInstruction(focus);
    setProposal(null);
    setPicks({});
    setModelUrl('');
    let cancelled = false;
    void userMemoryApi.getCurateModel().then((url) => {
      if (cancelled) return;
      setModelUrl((picked) => picked || url);
      if (source.trim() && opened === requestSeq.current) void runRef.current(false, url);
    }).catch(() => {
      if (!cancelled && source.trim()) setScreen('start');
    });
    return () => { cancelled = true; };
  }, [open, focus, source, imported]);

  const handleClose = useCallback(() => {
    requestSeq.current += 1;
    if (screen === 'running') void userMemoryApi.cancelCuration();
    onClose();
  }, [screen, onClose]);

  const cancelRun = useCallback(() => {
    requestSeq.current += 1;
    void userMemoryApi.cancelCuration();
    setScreen(proposal ? 'review' : 'start');
  }, [proposal]);

  const changes = useMemo(() => proposal?.changes ?? [], [proposal]);
  const ticked = changes.filter((change) => picks[change.key]?.checked);
  const usedAfter = ticked.reduce((sum, change) => {
    const removed = change.before.reduce((total, item) => total + item.text.length, 0);
    return sum - removed + (change.op === 'remove' ? 0 : (picks[change.key]?.text ?? '').trim().length);
  }, snapshot.usedChars);
  const overCap = usedAfter > snapshot.maxChars;
  const canApply = ticked.length > 0 && !overCap && ticked.every((change) => cardPickValid(change, picks[change.key], cardMaxChars));

  const apply = useCallback(async () => {
    if (!proposal) return;
    setBusy(true);
    try {
      const result = await userMemoryApi.applyCuration(proposal.id, ticked.map((change) => {
        const text = picks[change.key]?.text;
        return { key: change.key, ...(change.op !== 'remove' && text !== undefined && text !== change.text ? { text } : {}) };
      }));
      if (!result.ok) {
        setError(t('settings.memory.curate.expired'));
        setScreen('failed');
        return;
      }
      setApplied(result);
      setScreen('done');
      if (result.applied > 0) onApplied?.();
    } finally {
      setBusy(false);
    }
  }, [proposal, ticked, picks, t, onApplied]);

  const undo = useCallback(async () => {
    setBusy(true);
    try {
      setUndone((await userMemoryApi.undoCuration()).ok);
    } finally {
      setBusy(false);
    }
  }, []);

  const count = (key: string, value: number): string => fillTemplate(t(key), { count: value.toLocaleString(locale) });

  return (
    <AppModal
      opened={open}
      onClose={handleClose}
      title={label('title')}
      icon={importing ? <Download size={16} /> : <Sparkles size={16} />}
      size="lg"
      zIndex={Z_MODAL}
    >
      <Stack gap="md">
        {screen === 'start' && splitting && (
          <Group justify="space-between" align="center">
            <ModelDropdown value={modelUrl} onChange={setModelUrl} zIndex={Z_POPOVER} tooltipLabel={t('settings.memory.curate.model')} />
            <Group gap="xs">
              <AppButton variant="default" size="xs" onClick={handleClose}>{t('dialog.cancel')}</AppButton>
              <AppButton variant="filled" size="xs" leftSection={<Sparkles size={14} />} disabled={!modelUrl} onClick={() => { void run(false, modelUrl); }}>
                {t('settings.memory.split')}
              </AppButton>
            </Group>
          </Group>
        )}

        {screen === 'start' && !splitting && (
          <>
            <Stack gap={2}>
              {[...MEMORY_CURATE_PRESETS.map((preset) => preset.key), 'custom' as const].map((key) => (
                <NavItem
                  key={key}
                  active={direction === key}
                  hasMatch={false}
                  label={t(`settings.memory.curate.preset.${key}`)}
                  icon={DIRECTION_ICON[key]}
                  onClick={() => setDirection(key)}
                />
              ))}
            </Stack>
            {direction === 'custom' && (
              <AppTextarea
                value={instruction}
                onChange={(event) => setInstruction(event.currentTarget.value)}
                placeholder={t('settings.memory.curate.instruction.placeholder')}
                aria-label={t('settings.memory.curate.preset.custom')}
                autoFocus
                autosize
                minRows={2}
                maxRows={6}
              />
            )}
            <Group justify="space-between" align="center">
              <ModelDropdown value={modelUrl} onChange={setModelUrl} zIndex={Z_POPOVER} tooltipLabel={t('settings.memory.curate.model')} />
              <Group gap="xs">
                <AppButton variant="default" size="xs" onClick={handleClose}>{t('dialog.cancel')}</AppButton>
                <AppButton
                  variant="filled"
                  size="xs"
                  leftSection={<Sparkles size={14} />}
                  disabled={!modelUrl || (direction === 'custom' && !instruction.trim())}
                  onClick={() => { void run(false, modelUrl); }}
                >
                  {t('settings.memory.curate.start')}
                </AppButton>
              </Group>
            </Group>
          </>
        )}

        {screen === 'running' && (
          <Group justify="space-between" align="center">
            <Group gap={8}>
              <Loader size="xs" />
              <Text fz="var(--font-size-sm)" c="dimmed">{label('running')}</Text>
            </Group>
            <AppButton variant="default" size="xs" onClick={cancelRun}>{t('dialog.cancel')}</AppButton>
          </Group>
        )}

        {screen === 'review' && (
          <>
            {changes.length === 0
              ? <Text fz="var(--font-size-sm)" c="dimmed">{label('nothing')}</Text>
              : (
                <Stack gap={6}>
                  <Group justify="space-between" gap={8}>
                    <Text fz="var(--font-size-sm)" c="dimmed">{count(importing ? 'settings.memory.import.count' : 'settings.memory.curate.count', changes.length)}</Text>
                    <Text fz="var(--font-size-sm)" c="dimmed">
                      {fillTemplate(t('settings.memory.curate.usage'), { before: snapshot.usedChars.toLocaleString(locale), after: Math.max(0, usedAfter).toLocaleString(locale) })}
                    </Text>
                  </Group>
                  {changes.map((change) => (
                    <MemoryCurateCard
                      key={change.key}
                      change={change}
                      pick={picks[change.key] ?? { checked: false }}
                      maxChars={cardMaxChars}
                      onChange={(pick) => setPicks((current) => ({ ...current, [change.key]: pick }))}
                      t={t}
                    />
                  ))}
                  {overCap && (
                    <StatusLine tone="warning">{fillTemplate(t('settings.memory.curate.overCap'), { max: snapshot.maxChars.toLocaleString(locale) })}</StatusLine>
                  )}
                </Stack>
              )}
            {importing && changes.length > 0 && imported.duplicates > 0 && (
              <Text fz="var(--font-size-sm)" c="dimmed">{count('settings.memory.import.duplicates', imported.duplicates)}</Text>
            )}
            <Stack gap={6}>
              {}
              {!importing && (
                <AppTextarea
                  value={feedback}
                  onChange={(event) => setFeedback(event.currentTarget.value)}
                  placeholder={t('settings.memory.curate.feedback')}
                  aria-label={t('settings.memory.curate.feedback')}
                  autosize
                  minRows={1}
                  maxRows={4}
                />
              )}
              <Group justify={importing ? 'flex-end' : 'space-between'} align="center">
                {!importing && (
                  <AppButton variant="default" size="xs" leftSection={<RotateCcw size={13} />} disabled={!feedback.trim()} onClick={() => { void run(true, modelUrl); }}>
                    {t('settings.memory.curate.repropose')}
                  </AppButton>
                )}
                <Group gap="xs">
                  <AppButton variant="default" size="xs" onClick={handleClose}>{t('dialog.cancel')}</AppButton>
                  {changes.length > 0 && (
                    <AppButton variant="filled" size="xs" leftSection={<Check size={13} />} loading={busy} disabled={!canApply} onClick={() => { void apply(); }}>
                      {count('settings.memory.curate.apply', ticked.length)}
                    </AppButton>
                  )}
                </Group>
              </Group>
            </Stack>
          </>
        )}

        {screen === 'done' && applied && (
          <Stack gap={6}>
            <Text fz="var(--font-size-base)">
              {undone === true
                ? t('settings.memory.curate.undone')
                : applied.applied > 0 ? fillTemplate(label('done'), { count: applied.applied.toLocaleString(locale) }) : t('settings.memory.curate.none')}
            </Text>
            {undone === false && <Text fz="var(--font-size-sm)" c="var(--warning-text)">{t('settings.memory.curate.undoFailed')}</Text>}
            {applied.skipped > 0 && <Text fz="var(--font-size-sm)" c="var(--warning-text)">{count('settings.memory.curate.skipped', applied.skipped)}</Text>}
            {applied.failed > 0 && <Text fz="var(--font-size-sm)" c="var(--warning-text)">{count('settings.memory.curate.failedItems', applied.failed)}</Text>}
            <Group justify="flex-end" gap="xs" mt={4}>
              {applied.undoable && undone === null && (
                <AppButton variant="default" size="xs" leftSection={<Undo2 size={13} />} loading={busy} onClick={() => { void undo(); }}>
                  {t('settings.memory.curate.undo')}
                </AppButton>
              )}
              <AppButton variant="filled" size="xs" onClick={handleClose}>{t('settings.memory.curate.close')}</AppButton>
            </Group>
          </Stack>
        )}

        {screen === 'failed' && (
          <Stack gap="xs">
            <Alert color="var(--mantine-color-error)" icon={<TriangleExclamationPoint size={14} />} p="xs">
              <Stack gap={2}>
                <Text fz="xs" fw={600}>{t('settings.memory.curate.failed')}</Text>
                {error && <Text fz="xs" style={{ overflowWrap: 'anywhere' }}>{error}</Text>}
              </Stack>
            </Alert>
            <Group justify="flex-end" gap="xs">
              <AppButton variant="default" size="xs" onClick={handleClose}>{t('dialog.cancel')}</AppButton>
              {}
              {!importing && (
                <AppButton variant="filled" size="xs" onClick={() => setScreen('start')}>{t('settings.memory.curate.retry')}</AppButton>
              )}
            </Group>
          </Stack>
        )}
      </Stack>
    </AppModal>
  );
};
