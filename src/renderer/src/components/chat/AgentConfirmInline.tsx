import React, { useEffect, useId, useRef } from 'react';
import { Box, Group, Text } from '@mantine/core';
import { useShallow } from 'zustand/react/shallow';
import type { AgentConfirmPayload } from '../../../../shared/types';
import { useI18nStore } from '../../store/i18nStore';
import { useAgentConfirmStore } from '../../store/agentConfirmStore';
import { ActionFormView, formHeading } from '../actionForm/ActionFormView';
import { ClosedSendCard } from '../actionForm/ClosedSendCard';
import { AgentConfirmContent, confirmHeading } from '../AgentConfirmContent';

export const AgentConfirmInline: React.FC<{ runId: string }> = ({ runId }) => {
  const t = useI18nStore((s) => s.t);
  const request = useAgentConfirmStore((s) => s.queue.find((item) => item.runId === runId));
  const closed = useAgentConfirmStore(useShallow((s) => s.closed.filter((item) => item.runId === runId)));
  return (
    <>
      {closed.map((one) => {
        const { title, icon } = formHeading(one.draft.form, t);
        return <Card key={one.id} id={one.id} title={title} icon={icon}><ClosedSendCard closed={one} /></Card>;
      })}
      {request && <RequestCard key={request.id} request={request} />}
    </>
  );
};

function RequestCard({ request }: { request: AgentConfirmPayload }) {
  const t = useI18nStore((s) => s.t);
  const respond = useAgentConfirmStore((s) => s.respond);
  const form = request.kind === 'mcp' ? request.form : undefined;
  if (form) {
    const { title, icon } = formHeading(form, t);
    return (
      <Card id={request.id} title={title} icon={icon} aside={request.kind === 'mcp' ? request.serverName : undefined}>
        <ActionFormView id={request.id} place="inline" onRespond={(choice) => respond(request.id, choice)} />
      </Card>
    );
  }
  const { titleKey, icon } = confirmHeading(request);
  return (
    <Card id={request.id} title={t(titleKey)} icon={icon}>
      <AgentConfirmContent request={request} onRespond={(choice) => respond(request.id, choice)} />
    </Card>
  );
}

function Card({ id, title, icon, aside, children }: { id: string; title: string; icon: React.ReactNode; aside?: string; children: React.ReactNode }) {
  const showInline = useAgentConfirmStore((s) => s.showInline);
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => showInline(id), [showInline, id]);
  useEffect(() => {
    if (ref.current?.checkVisibility?.() === false) return;
    ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  return (
    <Box
      ref={ref}
      role="group"
      aria-labelledby={titleId}
      data-agent-confirm={id}
      mt={8}
      mb={16}
      p={16}
      style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 10 }}
    >
      <Group gap={8} mb={12} wrap="nowrap" c="var(--text-primary)">
        {icon}
        <Text id={titleId} fz="var(--font-size-base)" fw={600} c="var(--text-primary)">
          {title}
        </Text>
        {aside && <Text fz="var(--font-size-sm)" c="var(--text-muted)" ml="auto" truncate="end">{aside}</Text>}
      </Group>
      {children}
    </Box>
  );
}
