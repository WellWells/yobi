import React, { useEffect, useId, useRef } from 'react';
import { Box, Group, Text } from '@mantine/core';
import type { AgentConfirmPayload } from '../../../../shared/types';
import { useI18nStore } from '../../store/i18nStore';
import { useAgentConfirmStore } from '../../store/agentConfirmStore';
import { AgentConfirmContent, confirmHeading } from '../AgentConfirmContent';

/**
 * A run's confirmation inside its own turn instead of a modal over the whole window.
 * The same content and buttons as the modal; it registers itself as shown so the modal stays down
 * for it (`confirmPlace`).
 */
export const AgentConfirmInline: React.FC<{ runId: string }> = ({ runId }) => {
  const request = useAgentConfirmStore((s) => s.queue.find((item) => item.runId === runId));
  if (!request) return null;
  return <InlineCard key={request.id} request={request} />;
};

function InlineCard({ request }: { request: AgentConfirmPayload }) {
  const t = useI18nStore((s) => s.t);
  const respond = useAgentConfirmStore((s) => s.respond);
  const showInline = useAgentConfirmStore((s) => s.showInline);
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => showInline(request.id), [showInline, request.id]);
  // It arrives under the turn being watched; bring it into view without taking focus from the composer.
  useEffect(() => {
    if (ref.current?.checkVisibility?.() === false) return;
    ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const { titleKey, icon } = confirmHeading(request);
  return (
    <Box
      ref={ref}
      role="group"
      aria-labelledby={titleId}
      data-agent-confirm={request.id}
      mt={8}
      mb={16}
      p={16}
      style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 10 }}
    >
      <Group gap={8} mb={12} wrap="nowrap" c="var(--text-primary)">
        {icon}
        <Text id={titleId} fz="var(--font-size-base)" fw={600} c="var(--text-primary)">
          {t(titleKey)}
        </Text>
      </Group>
      <AgentConfirmContent request={request} onRespond={(choice) => respond(request.id, choice)} />
    </Box>
  );
}
