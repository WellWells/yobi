import React from 'react';
import { ActionIcon, Box, Code, Group, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { Bot, Clock, FolderInput, Keyboard, MessagesSquare, MonitorCog, MousePointerClick, Play, SquareSlash, Square } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { FlowDefinition, TriggerType } from '../../../../shared/types';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { comboLabel } from '../../../../shared/shortcuts';
import { describeSchedule } from '../../../../shared/flowScheduleSummary';
import { computerIsMac } from '../../utils/computerPlatform';
import { TemplateIcon } from './TemplateIcon';
import type { FlowTemplate } from './examples';
import type { FlowRowStatus } from './flowRowStatus';
import { runsFromButton, triggerFact } from './flowHomeModel';
import type { FlowSearchHit } from './flowSearch';
import { FlowHitLine, hitHasLine } from './FlowHitLine';
import classes from './FlowHome.module.css';

export const TRIGGER_ICON: Record<TriggerType, LucideIcon> = {
  hotkey: Keyboard,
  cron: Clock,
  manual: MousePointerClick,
  bot: Bot,
  chat: SquareSlash,
  system: MonitorCog,
  file: FolderInput,
  message: MessagesSquare,
};

const TONE_COLOR: Record<FlowRowStatus['tone'], string> = {
  error: 'var(--error-text)',
  warning: 'var(--warning-text)',
  dimmed: 'var(--text-muted)',
};

interface FlowCardProps {
  flow: FlowDefinition;
  status: FlowRowStatus | null;
  running: boolean;
  t: (key: string) => string;
  hit?: FlowSearchHit;
  onOpen: () => void;
  onRun: () => void;
  onStop: () => void;
}

export const FlowCard: React.FC<FlowCardProps> = ({ flow, status, running, t, hit, onOpen, onRun, onStop }) => {
  const Icon = TRIGGER_ICON[flow.trigger.type] ?? MousePointerClick;
  const name = flow.name || t('flow.flowName');
  const description = flow.description?.trim()
    || fillTemplate(t('flow.home.steps'), { count: String(flow.steps.length) });
  const line = running ? t('flow.home.running') : status?.text ?? triggerFact(flow.trigger, t, computerIsMac);
  const tone = running ? 'dimmed' : status?.tone ?? 'dimmed';
  const runLabel = `${t(running ? 'flow.stopFlow' : 'flow.runFlow')} ${name}`;
  return (
    <Box className={classes.card} data-disabled={!flow.enabled || undefined}>
      {}
      <UnstyledButton
        className={classes.cardOpen}
        onClick={onOpen}
      >
        <Box className={classes.triggerMark} aria-hidden><Icon size={15} /></Box>
        <Box className={classes.body}>
          <Text fz="sm" fw={600} truncate>{name}</Text>
          {hit && hitHasLine(hit) ? <FlowHitLine flow={flow} hit={hit} t={t} /> : <Text fz="xs" c="var(--text-muted)" lineClamp={2} lh={1.45}>{description}</Text>}
          <Group gap={6} wrap="nowrap" mt={2}>
            <Text fz="xs" c={TONE_COLOR[tone]} truncate style={{ fontVariantNumeric: 'tabular-nums' }}>
              {line}
            </Text>
            {!flow.enabled && <Text fz="xs" c="var(--text-muted)" style={{ flexShrink: 0 }}>{`· ${t('flow.home.disabled')}`}</Text>}
          </Group>
        </Box>
      </UnstyledButton>
      {(running || runsFromButton(flow)) && (
        <Box className={classes.cardRun} data-running={running || undefined}>
          <Tooltip label={t(running ? 'flow.stopFlow' : 'flow.runFlow')} position="top">
            <ActionIcon variant="subtle" size={28} radius="sm" aria-label={runLabel} onClick={running ? onStop : onRun}>
              {running ? <Square size={13} /> : <Play size={14} />}
            </ActionIcon>
          </Tooltip>
        </Box>
      )}
    </Box>
  );
};

interface TemplateCardProps {
  template: FlowTemplate;
  t: (key: string) => string;
  locale: string;
  onPick: (template: FlowTemplate) => void;
}

export const TemplateCard: React.FC<TemplateCardProps> = ({ template, t, locale, onPick }) => {
  const invoked = Boolean(template.command || template.hotkey);
  const trigger = invoked ? null : template.build(t, locale).trigger;
  const schedule = trigger?.type === 'cron' ? describeSchedule(trigger, t) : '';
  return (
    <UnstyledButton
      className={`${classes.card} ${classes.cardOpen}`}
      onClick={() => onPick(template)}
    >
      <TemplateIcon template={template} size={28} />
      <Box className={classes.body}>
        <Text fz="sm" fw={600} truncate>{t(template.titleKey)}</Text>
        <Text fz="xs" c="var(--text-muted)" lineClamp={2} lh={1.45}>{t(template.descKey)}</Text>
        {}
        <Box mt={2}>
          {invoked ? (
            <Code fz={11} fw={600}>
              {template.command ? `/${template.command}` : comboLabel(template.hotkey ?? '', computerIsMac)}
            </Code>
          ) : schedule ? (
            <Group gap={4} wrap="nowrap" c="var(--text-muted)">
              <Clock size={12} />
              <Text fz="xs" c="var(--text-muted)" truncate>{schedule}</Text>
            </Group>
          ) : (
            <Text fz="xs" c="var(--text-muted)">
              {template.setupCount > 0
                ? fillTemplate(t('flow.templates.setup'), { count: String(template.setupCount) })
                : t('flow.templates.ready')}
            </Text>
          )}
        </Box>
      </Box>
    </UnstyledButton>
  );
};
