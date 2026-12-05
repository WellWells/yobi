import React from 'react';
import { Checkbox, Table } from '@mantine/core';

export interface KnowledgeCheckCellProps {
  header?: boolean;
  width?: number;
  checked: boolean;
  indeterminate?: boolean;
  focusable?: boolean;
  onToggle: () => void;
  label: string;
}

export function KnowledgeCheckCell({ header = false, width, checked, indeterminate, focusable = false, onToggle, label }: KnowledgeCheckCellProps): React.ReactElement {
  const Cell = header ? Table.Th : Table.Td;
  return (
    <Cell
      w={width}
      onClick={(event: React.MouseEvent) => {
        event.stopPropagation();
        onToggle();
      }}
      onDoubleClick={(event: React.MouseEvent) => event.stopPropagation()}
    >
      {}
      <Checkbox
        size="xs"
        tabIndex={focusable ? undefined : -1}
        checked={checked}
        indeterminate={indeterminate}
        readOnly
        aria-label={label}
      />
    </Cell>
  );
}
