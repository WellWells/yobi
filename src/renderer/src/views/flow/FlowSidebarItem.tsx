import React, { useRef } from 'react';
import { Badge, Box, Checkbox, Group, Loader, Stack, Text, Tooltip } from '@mantine/core';
import { TriangleExclamationPoint } from 'lucide-react';
import { ToggleSwitch } from '../../components/ToggleSwitch';
import { RowMoreButton } from '../../components/RowMoreButton';
import type { MenuAnchor } from '../../components/RowMoreButton';
import { SwipeRow } from '../../components/SwipeRow';
import { menuAnchorUnderRow, swipeAnchorElement } from '../../utils/rowSwipe';
import { flowTrailingActions } from '../../utils/rowSwipeActions';
import type { FlowDefinition } from '../../../../shared/types';
import { fillTemplate } from '../../../../shared/fillTemplate';
import type { FlowIssue } from '../../../../shared/flowIssues';
import { describeFlowIssue } from './flowIssueText';
import type { FlowRowStatus } from './flowRowStatus';
import styles from './FlowSidebarItem.module.css';

export interface FlowSidebarItemProps {
  flow: FlowDefinition;
  indented?: boolean;
  selected: boolean;
  isRunning: boolean;
  issues: FlowIssue[];
  status?: FlowRowStatus | null;
  t: (k: string) => string;
  selectMode: boolean;
  checked: boolean;
  onToggleSelect: () => void;
  onRowClick: (mods: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onOpenMenuAt: (at: MenuAnchor) => void;
  menuOpen: boolean;
  onToggleEnabled: (enabled: boolean) => void;
  onDelete: () => void;
  tabStop?: boolean;
}

function issueId(issue: FlowIssue): string {
  return `${issue.kind} ${issue.scope ?? ''} ${issue.command ?? ''}`;
}

const STATUS_COLOR: Record<FlowRowStatus['tone'], string> = {
  error: 'var(--error-text)',
  warning: 'var(--warning-text)',
  dimmed: 'dimmed',
};

const RowStatusText: React.FC<{ status: FlowRowStatus }> = ({ status }) => {
  const text = (
    <Text
      fz="var(--font-size-xs)"
      c={STATUS_COLOR[status.tone]}
      lineClamp={1}
      aria-label={status.detail.length > 0 ? [status.text, ...status.detail].join(' ') : undefined}
      style={{ minWidth: 0, fontVariantNumeric: 'tabular-nums' }}
    >
      {status.text}
    </Text>
  );
  if (status.detail.length === 0) return text;
  return (
    <Tooltip
      position="bottom-start"
      maw={280}
      multiline
      label={(
        <Stack gap={4}>
          {status.detail.map((line) => <Text key={line} fz="xs" lh={1.5}>{line}</Text>)}
        </Stack>
      )}
    >
      {text}
    </Tooltip>
  );
};

export const FlowSidebarItem: React.FC<FlowSidebarItemProps> = ({
  flow, indented = false, selected, isRunning, issues, status = null, t, selectMode, checked, onToggleSelect,
  onRowClick, onContextMenu, onOpenMenuAt, menuOpen, onToggleEnabled, onDelete, tabStop = true,
}) => {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const trailing = flowTrailingActions({ more: t('rowSwipe.more'), delete: t('common.delete') }, {
    onMore: () => {
      const row = rowRef.current;
      if (row) onOpenMenuAt(menuAnchorUnderRow(swipeAnchorElement(row).getBoundingClientRect()));
    },
    onDelete,
  });
  return (
    <Box className={styles.frame} data-indented={indented || undefined}>
    <SwipeRow trailing={trailing} disabled={selectMode}>
    <Box
      ref={rowRef}
      className={styles.row}
      data-flow-id={flow.id}
      data-selected={(selectMode ? checked : selected) ? 'true' : undefined}
      data-menu-open={menuOpen || undefined}
      onClick={(e) => onRowClick({ ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey })}
      onContextMenu={selectMode ? undefined : onContextMenu}
    >
      <Group justify="space-between" wrap="nowrap" gap="xs" align="center">
        {selectMode && (
          <Checkbox
            size="xs"
            checked={checked}
            onChange={onToggleSelect}
            onClick={(e) => e.stopPropagation()}
            aria-label={flow.name || t('flow.flowName')}
            style={{ flexShrink: 0 }}
          />
        )}
        <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
        {}
        <Group data-row-main justify="space-between" wrap="nowrap" gap="xs" align="center">
          <Text fz="var(--font-size-sm)" fw={500} lineClamp={1} style={{ minWidth: 0, flex: 1 }}>
            {flow.name || t('flow.flowName')}
          </Text>
        {}
        <Group gap="xs" wrap="nowrap" my={-3} style={{ flexShrink: 0 }}>
          {}
          {!selectMode && (
            <RowMoreButton
              label={t('common.moreActions')}
              menuOpen={menuOpen}
              onOpen={onOpenMenuAt}
              className={styles.rowMore}
              pointerOnly
            />
          )}
          {issues.length > 0 && (
            <Tooltip
              position="top"
              maw={280}
              multiline
              label={(
                <Stack gap={4}>
                  {issues.map((issue) => (
                    <Text key={issueId(issue)} fz="xs" lh={1.5}>{describeFlowIssue(issue, t)}</Text>
                  ))}
                </Stack>
              )}
            >
              {}
              <Box
                component="span"
                role="img"
                aria-label={issues.map((issue) => describeFlowIssue(issue, t)).join(' ')}
                style={{ display: 'inline-flex' }}
              >
                <TriangleExclamationPoint size={13} color="var(--warning-text)" />
              </Box>
            </Tooltip>
          )}
          {isRunning && (
            <Box component="span" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <Loader size={14} />
            </Box>
          )}
          <Box component="span" style={{ display: 'inline-flex' }} onPointerDown={(e) => e.stopPropagation()}>
            <Tooltip label={t('flow.enabled')} position="top">
              <Box component="span" style={{ display: 'inline-flex' }}>
                <ToggleSwitch
                  size="xs"
                  checked={flow.enabled}
                  tabIndex={tabStop ? undefined : -1}
                  aria-label={fillTemplate(t('a11y.b.enableFlow'), { name: flow.name || t('flow.flowName') })}
                  onChange={(e) => {
                    e.stopPropagation();
                    onToggleEnabled(e.currentTarget.checked);
                  }}
                />
              </Box>
            </Tooltip>
          </Box>
        </Group>
        </Group>
          <Group data-row-status gap={4} wrap="nowrap" style={{ minWidth: 0 }}>
            <Badge size="xs" variant="light" style={{ flexShrink: 0 }}>{t(`flow.trigger.${flow.trigger.type}`)}</Badge>
            {flow.extraTriggers && flow.extraTriggers.length > 0 && (
              <Badge size="xs" variant="light" color="gray" style={{ flexShrink: 0 }}>{`+${flow.extraTriggers.length}`}</Badge>
            )}
            {status && <RowStatusText status={status} />}
          </Group>
        </Stack>
      </Group>
    </Box>
    </SwipeRow>
    </Box>
  );
};
