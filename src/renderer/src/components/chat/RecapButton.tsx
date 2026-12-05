import { ActionIcon, Box, HoverCard } from '@mantine/core';
import { NotebookText } from 'lucide-react';
import { RecapBody } from './RecapLine';

interface RecapButtonProps {
  title: string;
  lines: readonly string[];
  emptyText: string;
  timeLabel: string;
  fresh: boolean;
  onSeen: () => void;
}

const CARD_OPEN_DELAY_MS = 250;
const CARD_CLOSE_DELAY_MS = 150;
const CARD_WIDTH = 360;
const EVENTS = { hover: true, focus: true, touch: true } as const;

export function RecapButton({ title, lines, emptyText, timeLabel, fresh, onSeen }: RecapButtonProps) {
  return (
    <HoverCard
      position="top-end"
      offset={8}
      openDelay={CARD_OPEN_DELAY_MS}
      closeDelay={CARD_CLOSE_DELAY_MS}
      events={EVENTS}
      width={CARD_WIDTH}
      shadow="md"
      onOpen={onSeen}
    >
      <HoverCard.Target>
        <ActionIcon
          data-recap-button
          variant={fresh ? 'light' : 'default'}
          radius="xl"
          size={30}
          aria-label={title}
          style={{ boxShadow: 'var(--shadow-md)' }}
        >
          <NotebookText size={15} />
        </ActionIcon>
      </HoverCard.Target>
      <HoverCard.Dropdown p={12}>
        <Box maw={CARD_WIDTH}>
          <RecapBody title={title} lines={lines} emptyText={emptyText} timeLabel={timeLabel} />
        </Box>
      </HoverCard.Dropdown>
    </HoverCard>
  );
}
