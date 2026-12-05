import React from 'react';
import { Box, Text } from '@mantine/core';
import { ChevronDown } from 'lucide-react';
import { sectionRowKey } from '../../utils/timeGroups';
import type { SidebarSectionKey } from '../../utils/timeGroups';
import styles from '../Sidebar.module.css';

interface SectionRowProps<K extends string> {
  section: K;
  label: string;
  collapsed: boolean;
  empty?: boolean;
  detail?: string;
  status?: React.ReactNode;
  actions?: React.ReactNode;
  onToggle: (section: K) => void;
  registerItemRef?: (key: string, node: HTMLDivElement | null) => void;
  tabbable: boolean;
}

function SectionRowView<K extends string = SidebarSectionKey>({
  section, label, collapsed, empty = false, detail, status, actions, onToggle, registerItemRef, tabbable,
}: SectionRowProps<K>): React.ReactElement {
  return (
    <Box
      ref={(node: HTMLDivElement | null) => registerItemRef?.(sectionRowKey(section), node)}
      role="treeitem"
      aria-level={1}
      aria-expanded={empty ? undefined : !collapsed}
      tabIndex={tabbable ? 0 : -1}
      className={styles.sectionRow}
    >
      <Box
        className={styles.sectionItem}
        data-empty={empty || undefined}
        onClick={empty ? undefined : () => onToggle(section)}
      >
        <Text component="span" fz="var(--font-size-sm)" fw={600} lh={1.5} truncate>{label}</Text>
        {detail && (
          <Text component="span" fz="var(--font-size-sm)" lh={1.5} c="var(--text-muted)" truncate className={styles.sectionDetail}>
            {`· ${detail}`}
          </Text>
        )}
        {!empty && <ChevronDown size={13} className={styles.sectionChevron} data-collapsed={String(collapsed)} aria-hidden />}
      </Box>
      {(status || actions) && <Box className={styles.sectionActions}>{status}{actions}</Box>}
    </Box>
  );
}

export const SectionRow = React.memo(SectionRowView) as typeof SectionRowView;
