import React from 'react';
import { Box, Code, Group, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { GroupHeader } from '../../components/GroupHeader';
import { ScrollChevron } from '../../components/ScrollChevron';
import { useDragScroll, useWheelScrollsSideways } from '../../hooks/useDragScroll';
import { useScrollEnds } from '../../hooks/useScrollEnds';
import { computerIsMac } from '../../utils/computerPlatform';
import { comboLabel } from '../../../../shared/shortcuts';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { TemplateIcon } from './TemplateIcon';
import type { FlowTemplate } from './examples';
import classes from './TemplateRail.module.css';

interface TemplateRailProps {
  label: string;
  blurb: string;
  templates: FlowTemplate[];
  t: (key: string) => string;
  onPick: (template: FlowTemplate) => void;
}

export const TemplateRail: React.FC<TemplateRailProps> = ({ label, blurb, templates, t, onPick }) => {
  const { ref, ends, measure, page } = useScrollEnds<HTMLDivElement>();
  const dragScroll = useDragScroll();
  useWheelScrollsSideways(ref);
  const overflows = ends.back || ends.forward;

  return (
    <Stack gap={10}>
      <Group justify="space-between" align="flex-end" wrap="nowrap" gap="sm">
        <Stack gap={2} miw={0}>
          <GroupHeader variant="plain" label={label} />
          <Text fz="xs" c="var(--text-muted)" lh={1.4}>
            {blurb}
          </Text>
        </Stack>
        {overflows && (
          <Group gap={2} wrap="nowrap">
            <ScrollChevron direction="back" disabled={!ends.back} onClick={() => page(-1)} />
            <ScrollChevron direction="forward" disabled={!ends.forward} onClick={() => page(1)} />
          </Group>
        )}
      </Group>

      <Box ref={ref} className={classes.rail} onScroll={measure} {...dragScroll}>
        {templates.map((tpl) => {
          const fact = tpl.command || tpl.hotkey
            ? (tpl.command ? `/${tpl.command}` : comboLabel(tpl.hotkey ?? '', computerIsMac))
            : tpl.setupCount > 0
              ? fillTemplate(t('flow.templates.setup'), { count: String(tpl.setupCount) })
              : t('flow.templates.ready');
          return (
            <Tooltip
              key={tpl.key}
              label={t(tpl.descKey)}
              position="bottom"
              maw={280}
              multiline
              events={{ hover: true, focus: true, touch: false }}
            >
              <UnstyledButton
                className={classes.tile}
                aria-label={`${t(tpl.titleKey)} ${fact} ${t(tpl.descKey)}`}
                onClick={() => { onPick(tpl); }}
              >
                <TemplateIcon template={tpl} size={28} />

                <Text fz="sm" fw={600} className={classes.title}>
                  {t(tpl.titleKey)}
                </Text>

                {}
                <Box className={classes.meta}>
                  {tpl.command || tpl.hotkey ? (
                    <Code fz={11} fw={600}>{fact}</Code>
                  ) : (
                    <Text fz={11} c="var(--text-muted)">{fact}</Text>
                  )}
                </Box>
              </UnstyledButton>
            </Tooltip>
          );
        })}
      </Box>
    </Stack>
  );
};
