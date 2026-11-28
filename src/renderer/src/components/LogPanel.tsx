import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Anchor, Box, Chip, Flex, Group, Pill, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { clipboardApi, systemApi } from '../api/electronApi';
import { useCopyFeedback } from '../hooks/useCopyFeedback';
import { useLogHistory } from '../hooks/useLogHistory';
import { fillTemplate } from '../../../shared/fillTemplate';
import { PanelToolbar, ToolbarIconButton, ToolbarSearchInput } from './PanelToolbar';
import { EmptyState } from './EmptyState';
import { CopyIconButton } from './CopyIconButton';
import { MIN_TARGET_PX } from './a11y';
import { Check, Copy, FolderOpen, ScrollText, Trash, Upload } from 'lucide-react';
import {
  LOG_LEVELS,
  filterLogs,
  isAllLevels,
  isolateLevel,
  parseLogLine,
  scopeRoot,
  splitLogLine,
  splitLogUrls,
  toggleLevel,
  toggleScope,
  type LogLevel,
  type LogTone,
} from './logFormat';
import styles from './LogPanel.module.css';
import { useShortcutAction } from '../shortcuts/useShortcutAction';

const toneTextColor: Record<LogTone, string> = {
  error: 'var(--error-text)',
  warning: 'var(--warning-text)',
  success: 'var(--success-text)',
  active: 'var(--mantine-color-accent-text)',
  plain: 'var(--text-secondary)',
};

const levelTagClass: Record<LogLevel, string> = {
  error: styles.levelError,
  warning: styles.levelWarning,
  info: styles.levelInfo,
};

/** The xs chip is 23px tall; the level filters are pointer targets in a row, so they get 24 (WCAG 2.5.8). */
const LEVEL_CHIP_VARS = (): { root: Record<string, string> } => ({ root: { '--chip-size': `${MIN_TARGET_PX}px` } });

const levelLabelKey: Record<LogLevel, string> = {
  error: 'log.level.error',
  warning: 'log.level.warning',
  info: 'log.level.info',
};

function openLogLink(event: React.MouseEvent<HTMLAnchorElement>): void {
  event.preventDefault();
  void clipboardApi.openExternalUrl(event.currentTarget.href);
}

/** The date a row starts, when the row above it is of another day. */
function dayHead(logs: readonly string[], index: number): string | undefined {
  const { date } = splitLogLine(logs[index]);
  if (!date) return undefined;
  return index === 0 || splitLogLine(logs[index - 1]).date !== date ? date : undefined;
}

interface LogEntryProps {
  log: string;
  index: number;
  onLevelClick: (level: LogLevel) => void;
  onScopeClick: (scope: string) => void;
  levelHint: string;
  levelLabels: Record<LogLevel, string>;
  scopeHint: string;
  /** Set on the first row of a day, which then heads it; the list reaches back over several. */
  day?: string;
}

export const LogEntry = React.memo<LogEntryProps>(({
  log, index, onLevelClick, onScopeClick, levelHint, levelLabels, scopeHint, day,
}) => {
  const t = useI18nStore((s) => s.t);
  const { time, scope, depth, text, level, tone, startsRun } = parseLogLine(log);
  const rowClass = [
    styles.logEntry,
    index % 2 !== 0 ? styles.odd : styles.even,
    startsRun && index > 0 ? styles.runStart : '',
  ].filter(Boolean).join(' ');

  const row = (
    <Flex className={rowClass} align="baseline" gap={8} px={6} py={3}>
      <UnstyledButton
        className={`${styles.level} ${levelTagClass[level]}`}
        onClick={() => onLevelClick(level)}
        aria-label={`${levelHint}: ${levelLabels[level]}`}
      >
        {`[${levelLabels[level]}]`}
      </UnstyledButton>
      {time && (
        <Text component="span" size="sm" lh={1.6} className={styles.logTime}>
          {time}
        </Text>
      )}
      <Flex gap={6} align="baseline" className={styles.message} style={{ paddingLeft: Math.min(depth, 4) * 14 }}>
        {scope && (
          <Tooltip label={scope} multiline>
            <UnstyledButton
              className={styles.scope}
              onClick={() => onScopeClick(scope)}
              aria-label={`${scopeHint}: ${scope}`}
            >
              {scope}
            </UnstyledButton>
          </Tooltip>
        )}
        <Text
          component="span"
          size="sm"
          c={toneTextColor[tone]}
          lh={1.6}
          fw={startsRun ? 600 : undefined}
          className={styles.logText}
        >
          {splitLogUrls(text).map((segment, i) => (segment.href ? (
            <Tooltip key={i} label={segment.href} inline multiline>
              <Anchor href={segment.href} inherit c="var(--mantine-color-accent-text)" underline="always" onClick={openLogLink}>
                {segment.text}
              </Anchor>
            </Tooltip>
          ) : (
            <React.Fragment key={i}>{segment.text}</React.Fragment>
          )))}
        </Text>
      </Flex>
      <Box className={styles.copyEntry}>
        <CopyIconButton value={log} copyLabel={t('log.copy.entry')} copiedLabel={t('common.copied')} size={MIN_TARGET_PX} />
      </Box>
    </Flex>
  );
  if (!day) return row;
  return (
    <>
      <Text className={styles.day} fz="var(--font-size-sm)" c="dimmed" px={6} pt={index > 0 ? 14 : 4} pb={6}>{day}</Text>
      {row}
    </>
  );
});

LogEntry.displayName = 'LogEntry';

/** A page of Settings: it takes no props, so the redraws of Settings around it never reach it. */
export const LogPanel = React.memo(() => {
  const { logs, shown, clearLogs, logLevelRequest, clearLogLevelRequest } = useAppStore(
    useShallow((s) => ({
      logs: s.logs,
      shown: s.currentView === 'logs',
      clearLogs: s.clearLogs,
      logLevelRequest: s.logLevelRequest,
      clearLogLevelRequest: s.clearLogLevelRequest,
    })),
  );
  const t = useI18nStore((s) => s.t);
  const { copied: logsCopied, copy: copyLogs } = useCopyFeedback();
  const viewportRef = useRef<HTMLDivElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const isNearBottomRef = useRef(true);
  const [query, setQuery] = useState('');
  const [levels, setLevels] = useState<LogLevel[]>([...LOG_LEVELS]);
  const [scope, setScope] = useState('');
  // Clearing empties the page, not the log files: earlier lines stay away until another view asks
  // for some of them (or Yobi starts again).
  const [cleared, setCleared] = useState(false);

  // Arriving from another view that asked for a specific level, e.g. the failure count in
  // the statistics page, or one failing step's flow. Consumed once so the filter stays the
  // user's after that.
  useEffect(() => {
    if (!logLevelRequest) return;
    setLevels([...logLevelRequest.levels]);
    setQuery('');
    setScope(logLevelRequest.scope ?? '');
    setCleared(false);
    // Start from the newest match, wherever the list was left.
    isNearBottomRef.current = true;
    clearLogLevelRequest();
  }, [logLevelRequest, clearLogLevelRequest]);

  const allLevels = isAllLevels(levels);
  const isFiltering = query.trim().length > 0 || !allLevels || scope !== '';

  const filter = useMemo(() => ({ query, levels, scope }), [query, levels, scope]);
  const history = useLogHistory(filter, { enabled: shown && !cleared, before: logs[0] });

  // Two lists, so a line arriving filters this session's lines and never the earlier ones again.
  const visibleEarlier = useMemo(
    () => (cleared ? [] : filterLogs(history.lines, filter)),
    [history.lines, filter, cleared],
  );
  const visibleLive = useMemo(() => filterLogs(logs, filter), [logs, filter]);
  const visibleLogs = useMemo(
    () => (visibleEarlier.length > 0 ? [...visibleEarlier, ...visibleLive] : visibleLive),
    [visibleEarlier, visibleLive],
  );

  const handleClear = useCallback(() => {
    clearLogs();
    setCleared(true);
  }, [clearLogs]);
  const handleOpenFolder = useCallback(() => { void systemApi.openLogDir(); }, []);

  const handleScopeClick = useCallback((clicked: string) => {
    setScope((current) => toggleScope(current, scopeRoot(clicked)));
  }, []);

  const handleScopeClear = useCallback(() => setScope(''), []);

  const handleLevelClick = useCallback((level: LogLevel) => {
    setLevels((current) => isolateLevel(current, level));
  }, []);

  // With "All" on, the level chips show unchecked and picking one narrows to it; otherwise
  // they toggle, and turning the last level off (or the last missing one on) goes back to "All".
  const handleLevelToggle = useCallback((level: LogLevel) => {
    setLevels((current) => (isAllLevels(current) ? [level] : toggleLevel(current, level)));
  }, []);

  const handleAllLevels = useCallback(() => setLevels([...LOG_LEVELS]), []);

  const handleExport = useCallback(() => {
    const content = visibleLogs.join('\n');
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const now = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.href = url;
    a.download = `yobi-logs-${now}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }, [visibleLogs]);

  useShortcutAction('nav.find', () => {
    filterInputRef.current?.focus();
    filterInputRef.current?.select();
  }, 'logs');

  const rowVirtualizer = useVirtualizer({
    count: visibleLogs.length,
    getScrollElement: () => viewportRef.current,
    estimateSize: () => 26,
    overscan: 15,
  });

  const handleScroll = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const { scrollTop, scrollHeight, clientHeight } = viewport;
    isNearBottomRef.current = scrollHeight - scrollTop - clientHeight <= 100;
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.addEventListener('scroll', handleScroll, { passive: true });
    return () => viewport.removeEventListener('scroll', handleScroll);
  }, [handleScroll]);

  useEffect(() => {
    if (!isNearBottomRef.current || visibleLogs.length === 0) return;
    rowVirtualizer.scrollToIndex(visibleLogs.length - 1, { align: 'end' });
  }, [visibleLogs.length, rowVirtualizer]);

  const scopeHint = t('log.scope.filter');
  const levelHint = t('log.level.filter');

  const levelLabels = useMemo(() => ({
    error: t(levelLabelKey.error),
    warning: t(levelLabelKey.warning),
    info: t(levelLabelKey.info),
  }), [t]);

  return (
    <Stack gap={0} h="100%" className={styles.panel} style={{ overflow: 'hidden' }}>
      {/* The pane beside the settings nav is narrow in a small window: there the level chips take a
          row of their own under the rest (by the pane's width, not the window's; LogPanel.module.css). */}
      <PanelToolbar className={styles.toolbar} justify="flex-start">
        <ToolbarSearchInput
          ref={filterInputRef}
          flex="0 1 220px"
          miw={110}
          value={query}
          onChange={setQuery}
          placeholder={t('log.filter.placeholder')}
          clearLabel={t('log.filter.clear')}
        />

        <Group gap={4} wrap="nowrap" className={styles.levels} style={{ flexShrink: 0 }}>
          <Chip
            size="xs"
            vars={LEVEL_CHIP_VARS}
            variant="outline"
            color="brand"
            checked={allLevels}
            onChange={handleAllLevels}
          >
            {t('log.level.all')}
          </Chip>
          {LOG_LEVELS.map((level) => (
            <Chip
              key={level}
              size="xs"
              vars={LEVEL_CHIP_VARS}
              variant="outline"
              color="brand"
              checked={!allLevels && levels.includes(level)}
              onChange={() => handleLevelToggle(level)}
            >
              {levelLabels[level]}
            </Chip>
          ))}
        </Group>

        {scope && (
          <Pill
            size="md"
            withRemoveButton
            onRemove={handleScopeClear}
            removeButtonProps={{ 'aria-label': t('log.scope.clear') }}
            style={{ flex: '0 1 auto', minWidth: 60, maxWidth: 200 }}
          >
            {scope}
          </Pill>
        )}

        <Group gap={4} wrap="nowrap" ml="auto" style={{ flexShrink: 0 }}>
          <Text fz="var(--font-size-sm)" c="dimmed" mr={4} style={{ whiteSpace: 'nowrap' }}>
            {`${visibleLogs.length.toLocaleString()}${history.truncated && !cleared ? '+' : ''} ${t('log.entries')}`}
          </Text>
          <ToolbarIconButton icon={FolderOpen} label={t('log.openFolder')} onClick={handleOpenFolder} />
          <ToolbarIconButton
            icon={logsCopied ? Check : Copy}
            label={logsCopied ? t('common.copied') : t('log.copy.filtered')}
            onClick={() => { void copyLogs(visibleLogs.join('\n')); }}
            disabled={visibleLogs.length === 0}
          />
          <ToolbarIconButton
            icon={Upload}
            label={t('log.export')}
            onClick={handleExport}
            disabled={visibleLogs.length === 0}
          />
          <ToolbarIconButton
            icon={Trash}
            label={t('log.clear')}
            onClick={handleClear}
            disabled={visibleLogs.length === 0}
          />
        </Group>
      </PanelToolbar>

      <Box
        flex={1}
        ref={viewportRef}
        bg="var(--mantine-color-body)"
        px={10}
        py={10}
        ff="var(--font-mono)"
        fz="var(--font-size-sm)"
        style={{ overflowY: 'auto' }}
      >
        {visibleLogs.length === 0 ? (
          <EmptyState
            icon={ScrollText}
            label={isFiltering ? t('log.empty.filtered') : t('log.empty')}
            busy={history.loading && !cleared}
            fill
          >
            {/* The files keep a few days only; without this an older failure reads as never logged. */}
            {isFiltering && history.since && !cleared && (
              <Text fz="var(--font-size-sm)">
                {fillTemplate(t('log.empty.since'), { time: history.since })}
              </Text>
            )}
          </EmptyState>
        ) : (
          <Box style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}>
            {rowVirtualizer.getVirtualItems().map((virtualRow) => (
              <Box
                key={virtualRow.key}
                ref={rowVirtualizer.measureElement}
                data-index={virtualRow.index}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualRow.start}px)`,
                }}
              >
                <LogEntry
                  log={visibleLogs[virtualRow.index]}
                  index={virtualRow.index}
                  onLevelClick={handleLevelClick}
                  onScopeClick={handleScopeClick}
                  levelHint={levelHint}
                  levelLabels={levelLabels}
                  scopeHint={scopeHint}
                  day={dayHead(visibleLogs, virtualRow.index)}
                />
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </Stack>
  );
});

LogPanel.displayName = 'LogPanel';
