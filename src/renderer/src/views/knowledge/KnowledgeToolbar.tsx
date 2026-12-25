import React, { useRef } from 'react';
import { Group } from '@mantine/core';
import { useMergedRef } from '@mantine/hooks';
import { Eraser, MessageSquareText, Plus, ScanSearch, Sparkles, Trash, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AiModelMenu } from '../../components/AiModelMenu';
import { AppButton } from '../../components/AppButton';
import { AtComputer } from '../../components/AtComputer';
import { ToolbarIconButton, ToolbarSearchInput } from '../../components/PanelToolbar';
import { useElementWidth } from '../../hooks/useElementWidth';
import { useRowWordsFit } from '../../hooks/useRowWordsFit';
import { useSystemTextScale } from '../../styles/systemTextScale';
import { fillTemplate } from '../../../../shared/fillTemplate';

const SEARCH_WIDTH = 220;

interface ToolProps extends Omit<React.ComponentPropsWithoutRef<'button'>, 'color' | 'style' | 'onClick'> {
  icon: LucideIcon;
  label: string;
  compact: boolean;
  danger?: boolean;
  loading?: boolean;
  onClick?: () => void;
}

const Tool = React.forwardRef<HTMLButtonElement, ToolProps>(({ icon: Icon, label, compact, danger = false, loading = false, disabled, onClick, ...rest }, ref) => (
  compact
    ? <ToolbarIconButton ref={ref} {...rest} icon={Icon} label={label} disabled={disabled || loading} onClick={() => onClick?.()} />
    : (
      <AppButton
        ref={ref}
        {...rest}
        size="compact-sm"
        variant="subtle"
        color={danger ? 'red' : undefined}
        leftSection={<Icon size={14} />}
        loading={loading}
        disabled={disabled}
        onClick={onClick}
        style={{ flexShrink: 0 }}
      >
        {label}
      </AppButton>
    )
));
Tool.displayName = 'Tool';

interface KnowledgeToolbarProps {
  adding: boolean;
  onAdd: () => void;
  picked: number;
  analyzing: number;
  summarized: number;
  onAsk: () => void;
  onAnalyze: (model: string) => void;
  onCancel: () => void;
  onClear: () => void;
  onDelete: () => void;
  inContent: boolean;
  onInContent: (inContent: boolean) => void;
  query: string;
  onQuery: (query: string) => void;
  t: (key: string) => string;
}

export const KnowledgeToolbar: React.FC<KnowledgeToolbarProps> = ({
  adding, onAdd, picked, analyzing, summarized, onAsk, onAnalyze, onCancel, onClear, onDelete, inContent, onInContent, query, onQuery, t,
}) => {
  const row = useRef<HTMLDivElement>(null);
  const [widthRef, width] = useElementWidth();
  const ref = useMergedRef(widthRef, row);
  const textScale = useSystemTextScale();
  const compact = !useRowWordsFit(row, width, [t('kb.page.add'), analyzing > 0, summarized > 0, textScale].join('|'));
  const none = picked === 0;
  return (
    <Group ref={ref} gap={6} wrap="nowrap" justify="space-between">
      <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
        <Tool data-kb-add="" icon={Plus} label={t('kb.page.add')} compact={compact} loading={adding} onClick={onAdd} />
        {}
        <Tool icon={MessageSquareText} label={t('kb.page.askSelected')} compact={compact} disabled={none} onClick={onAsk} />
        <AiModelMenu menuLabel={fillTemplate(t('kb.analyze.menu'), { count: String(picked) })} onPick={onAnalyze} disabled={none} position="bottom-start">
          <Tool icon={Sparkles} label={t('kb.analyze.action')} compact={compact} disabled={none} />
        </AiModelMenu>
        {analyzing > 0 && <Tool icon={X} label={t('kb.analyze.cancel')} compact={compact} onClick={onCancel} />}
        {summarized > 0 && <Tool icon={Eraser} label={t('kb.analyze.clear')} compact={compact} onClick={onClear} />}
        <AtComputer as="nothing">
          <Tool icon={Trash} label={t('kb.page.delete')} compact={compact} danger disabled={none} onClick={onDelete} />
        </AtComputer>
      </Group>
      <Group gap={6} wrap="nowrap" justify="flex-end" miw={0} style={{ flexShrink: compact ? 1 : 0 }}>
        <ToolbarIconButton icon={ScanSearch} label={t('kb.search.toggle')} active={inContent} onClick={() => onInContent(!inContent)} />
        <ToolbarSearchInput
          value={query}
          onChange={onQuery}
          placeholder={t(inContent ? 'kb.search.placeholder' : 'kb.page.filter')}
          clearLabel={t('kb.page.filterClear')}
          flex={compact ? `0 1 ${SEARCH_WIDTH}px` : 0}
          miw={compact ? 0 : SEARCH_WIDTH}
        />
      </Group>
    </Group>
  );
};
