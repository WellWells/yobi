import type React from 'react';
import type { FlowFolder } from '../../../../shared/flowFolders';
import type { FlowSidebarRow } from './flowSidebarRows';
import { folderRowKey } from '../../utils/sidebarOrder';
import { sectionRowKey } from '../../utils/timeGroups';
import { isMenuKey, walkTarget } from '../../components/sidebar/sidebarKeyNav';
import type { MenuAnchor } from '../../components/RowMoreButton';
import { menuAnchorUnderRow } from '../../utils/rowSwipe';
import { isComposingKey } from '../../utils/imeKeys';

export function flowRowKey(flowId: string): string {
  return `flow:${flowId}`;
}

export function flowTreeKeys(rows: readonly FlowSidebarRow[]): string[] {
  return rows.map((row) => {
    if (row.kind === 'section') return sectionRowKey(row.key);
    if (row.kind === 'folder') return folderRowKey(row.folder.name);
    return flowRowKey(row.flow.id);
  });
}

export interface FlowTreeKeyDeps {
  rows: readonly FlowSidebarRow[];
  refs: ReadonlyMap<string, HTMLElement>;
  dragging: boolean;
  openFlow: (flowId: string) => void;
  openFlowMenu: (flowId: string, at: MenuAnchor) => void;
  openFolderMenu: (folder: FlowFolder, flowIds: string[], at: MenuAnchor) => void;
}

function keyOfFocused(refs: ReadonlyMap<string, HTMLElement>): string | null {
  for (const [key, node] of refs.entries()) if (node === document.activeElement) return key;
  return null;
}

export function handleFlowTreeKey(e: React.KeyboardEvent<HTMLElement>, deps: FlowTreeKeyDeps): void {
  if (e.defaultPrevented || deps.dragging || isComposingKey(e.nativeEvent)) return;
  const key = keyOfFocused(deps.refs);
  if (key === null) return;
  const order = flowTreeKeys(deps.rows);
  const index = order.indexOf(key);
  const row = deps.rows[index];
  const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
  const target = plain ? walkTarget(e.key, index, order.length) : null;
  if (target !== null) {
    e.preventDefault();
    const next = order[target];
    if (next !== undefined && target !== index) deps.refs.get(next)?.focus();
    return;
  }
  if (!row) return;
  if (isMenuKey(e)) {
    const node = deps.refs.get(key);
    if (!node) return;
    e.preventDefault();
    const at = menuAnchorUnderRow(node.getBoundingClientRect());
    if (row.kind === 'flow') deps.openFlowMenu(row.flow.id, at);
    else if (row.kind === 'folder') deps.openFolderMenu(row.folder, row.flowIds, at);
    return;
  }
  if (row.kind !== 'flow' || !plain) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    deps.openFlow(row.flow.id);
    return;
  }
  if (e.key === 'ArrowLeft' && row.inFolder) {
    e.preventDefault();
    deps.refs.get(folderRowKey(row.inFolder))?.focus();
  }
}
