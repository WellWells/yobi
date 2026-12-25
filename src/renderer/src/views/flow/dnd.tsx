import React, { forwardRef, useMemo } from 'react';
import { ActionIcon, Tooltip } from '@mantine/core';
import { GripVertical } from 'lucide-react';
import { KeyboardSensor, MouseSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import type { Active, Announcements, DndContextProps, Over } from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { announce } from '../../store/announcerStore';
import { fillTemplate } from '../../../../shared/fillTemplate';

type Translate = (key: string) => string;

const PLACED_KEYS = {
  over: { slot: 'a11y.e.dnd.overSlot', target: 'a11y.e.dnd.overTarget', none: 'a11y.e.dnd.overNone' },
  end: { slot: 'a11y.e.dnd.endSlot', target: 'a11y.e.dnd.endTarget', none: 'a11y.e.dnd.endNone' },
} as const;

function positionOf(node: Active | Over | null, t: Translate): string | null {
  const sortable = (node?.data.current as { sortable?: { index: number; items: readonly unknown[] } } | undefined)?.sortable;
  if (!sortable || sortable.index < 0) return null;
  return fillTemplate(t('a11y.e.dnd.position'), { position: String(sortable.index + 1), total: String(sortable.items.length) });
}

export function useDndAccessibility(
  nameOf: (id: string) => string | null,
  t: Translate,
): NonNullable<DndContextProps['accessibility']> {
  return useMemo(() => {
    const name = (node: Active | Over | null): string => (node && nameOf(String(node.id))) || t('a11y.e.dnd.item');
    const say = (key: string, vars: Record<string, string>): undefined => {
      announce(fillTemplate(t(key), vars));
      return undefined;
    };
    const placed = (phase: 'over' | 'end', active: Active, over: Over | null): undefined => {
      const keys = PLACED_KEYS[phase];
      const subject = name(active);
      if (!over) return say(keys.none, { name: subject });
      const position = positionOf(over, t);
      if (position) return say(keys.slot, { name: subject, position });
      return say(keys.target, { name: subject, target: name(over) });
    };
    const announcements: Announcements = {
      onDragStart: ({ active }) => say('a11y.e.dnd.start', { name: name(active) }),
      onDragOver: ({ active, over }) => placed('over', active, over),
      onDragEnd: ({ active, over }) => placed('end', active, over),
      onDragCancel: ({ active }) => say('a11y.e.dnd.cancel', { name: name(active) }),
    };
    return {
      announcements,
      screenReaderInstructions: { draggable: t('a11y.e.dnd.instructions') },
      container: typeof document === 'undefined' ? undefined : document.body,
    };
  }, [nameOf, t]);
}

const KEYBOARD_SENSOR = { coordinateGetter: sortableKeyboardCoordinates };
const KEYBOARD_SENSOR_SPACE_ONLY = {
  coordinateGetter: sortableKeyboardCoordinates,
  keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
};

export function useFlowSensors(options?: { delay?: number; enterOpens?: boolean }) {
  const delay = options?.delay;
  const pointer = useMemo(
    () => ({ activationConstraint: delay ? { delay, tolerance: 5 } : { distance: 5 } }),
    [delay],
  );
  return useSensors(
    useSensor(delay ? MouseSensor : PointerSensor, pointer),
    useSensor(KeyboardSensor, options?.enterOpens ? KEYBOARD_SENSOR_SPACE_ONLY : KEYBOARD_SENSOR),
  );
}

interface DragHandleProps extends React.HTMLAttributes<HTMLButtonElement> {
  label: string;
  locked?: boolean;
}

export const DragHandle = forwardRef<HTMLButtonElement, DragHandleProps>(
  ({ label, locked = false, ...listeners }, ref) => {
    const grip = (
      <ActionIcon
        ref={ref}
        variant="subtle"
        color="gray"
        size={24}
        aria-label={label}
        disabled={locked}
        style={{ cursor: locked ? 'default' : 'grab', touchAction: 'none', flexShrink: 0 }}
        {...listeners}
      >
        <GripVertical size={14} />
      </ActionIcon>
    );
    if (locked) return grip;
    return <Tooltip label={label} position="right">{grip}</Tooltip>;
  },
);
DragHandle.displayName = 'DragHandle';
