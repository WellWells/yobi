import React, { useEffect, useState } from 'react';
import { Box, Stack, Text } from '@mantine/core';
import { useFileDialog } from '@mantine/hooks';
import { BookLock, Files, Globe, Library, Lightbulb, Paperclip, Plug, Sparkles, Waypoints, X } from 'lucide-react';
import { renderCandidateIcon } from '../../config/connectorIcons';
import { thinkingLevelLabel } from '../../config/thinkingControl';
import { connectorTitle } from '../../../../shared/builtinConnectors';
import { fillTemplate } from '../../../../shared/fillTemplate';
import type { KeywordCandidate } from '../../../../shared/connectorKeywords';
import { BottomSheet } from '../BottomSheet';
import { ListCard, ListRow } from '../ListCard';
import type { ModeChoices } from './ModeDropdown';
import { setThinking, setThinkingLevel, useThinkingControl } from './ThinkingPill';

export type ComposerSheetPage = 'all' | 'connectors' | 'knowledge' | 'thinking';

interface ComposerSheetProps {
  page: ComposerSheetPage | null;
  onPage: (page: ComposerSheetPage | null) => void;
  mode: ModeChoices;
  onRemoveConnectors: (ids: readonly string[]) => void;
  activeModelUrl: string;
  onAddFiles: (files: File[]) => void;
  attachBlocked: string | null;
  attachAccept: string;
  onRewrite?: () => void;
  t: (key: string) => string;
}

const ICON = 20;

export const ComposerSheet: React.FC<ComposerSheetProps> = ({
  page, onPage, mode, onRemoveConnectors, activeModelUrl, onAddFiles, attachBlocked, attachAccept, onRewrite, t,
}) => {
  const thinking = useThinkingControl(activeModelUrl);
  const picker = useFileDialog({
    multiple: true,
    accept: attachAccept,
    resetOnOpen: true,
    onChange: (files) => { if (files?.length) onAddFiles(Array.from(files)); },
  });
  const [shown, setShown] = useState<ComposerSheetPage>('all');
  useEffect(() => { if (page) setShown(page); }, [page]);
  const view = page ?? shown;

  const servers = mode.connectors.filter((connector) => !connector.knowledge);
  const bases = mode.connectors.filter((connector) => connector.knowledge);
  const picked = (items: KeywordCandidate[]): KeywordCandidate[] => items.filter(({ id }) => mode.activeConnectorIds.includes(id));
  const count = (items: KeywordCandidate[]): string => (picked(items).length > 0 ? String(picked(items).length) : '');
  const agentOn = mode.value === 'agent';

  const candidates = (items: KeywordCandidate[], clearLabel: string): React.ReactNode => (
    <>
      <ListCard>
        {items.map((item) => (
          <ListRow
            key={item.id}
            kind="check"
            icon={<Box component="span" display="flex" w={ICON} style={{ justifyContent: 'center', flexShrink: 0 }}>{renderCandidateIcon(item, ICON)}</Box>}
            label={connectorTitle(item, t)}
            on={mode.activeConnectorIds.includes(item.id)}
            onClick={() => mode.onToggleConnector(item.id)}
          />
        ))}
      </ListCard>
      {picked(items).length > 0 && (
        <ListCard>
          <ListRow icon={<X size={ICON} />} label={clearLabel} onClick={() => onRemoveConnectors(picked(items).map(({ id }) => id))} />
        </ListCard>
      )}
    </>
  );

  const titles: Record<ComposerSheetPage, string> = {
    all: t('composer.sheet.title'),
    connectors: t('chat.mode.connectors.title'),
    knowledge: t('chat.mode.knowledge.title'),
    thinking: t('chat.thinkingMode.label'),
  };
  const level = thinking.kind === 'menu' ? thinking.levels.find(({ id }) => id === thinking.level) : undefined;

  const pages: Record<Exclude<ComposerSheetPage, 'all'>, () => React.ReactNode> = {
    connectors: () => candidates(servers, t('chat.mode.connectors.clear')),
    knowledge: () => (
      <>
        {candidates(bases, t('chat.mode.knowledge.clear'))}
        {picked(bases).length > 0 && mode.onSetKnowledgeOnly && (
          <ListCard>
            <ListRow
              kind="switch"
              icon={<BookLock size={ICON} />}
              label={t('chat.mode.knowledgeOnly.toggle')}
              note={t('chat.mode.knowledgeOnly.description')}
              on={mode.knowledgeOnly ?? false}
              onClick={() => mode.onSetKnowledgeOnly?.(!mode.knowledgeOnly)}
            />
            {mode.knowledgeOnly && (mode.knowledgeFileCount ?? 0) > 0 && mode.onWholeKnowledge && (
              <ListRow
                icon={<Files size={ICON} />}
                label={t('chat.mode.knowledgeFiles.whole')}
                note={fillTemplate(t('chat.mode.knowledgeFiles.description'), { count: String(mode.knowledgeFileCount) })}
                onClick={mode.onWholeKnowledge}
              />
            )}
          </ListCard>
        )}
      </>
    ),
    thinking: () => thinking.kind === 'menu' && (
      <>
        {thinking.toggle && (
          <ListCard>
            <ListRow
              kind="switch"
              label={t('chat.thinkingMode.label')}
              on={thinking.toggle.on}
              onClick={() => setThinking(thinking.provider, !thinking.toggle?.on)}
            />
          </ListCard>
        )}
        <Stack gap={6}>
          <Text fz="var(--font-size-sm)" c="var(--text-muted)" px="md">{t('chat.thinkingMode.effort')}</Text>
          <ListCard>
            {thinking.levels.map((each) => (
              <ListRow
                key={each.id}
                kind="check"
                label={thinkingLevelLabel(thinking.provider, each, t)}
                on={each.id === thinking.level}
                onClick={() => setThinkingLevel(thinking.provider, each.id)}
              />
            ))}
          </ListCard>
        </Stack>
      </>
    ),
  };

  return (
    <BottomSheet
      opened={page !== null}
      onClose={() => onPage(null)}
      title={titles[view]}
      {...(view === 'all' ? {} : { onBack: () => onPage('all') })}
      next={view === 'all' ? null : <Stack gap="md">{pages[view]()}</Stack>}
    >
      <Stack gap="md">
        <ListCard>
          <ListRow
            icon={<Paperclip size={ICON} />}
            label={t('attach.add')}
            note={attachBlocked ?? undefined}
            disabled={attachBlocked !== null}
            onClick={() => { picker.open(); onPage(null); }}
          />
          {onRewrite && (
            <ListRow icon={<Sparkles size={ICON} />} label={t('settings.promptAuthor.button')} onClick={() => { onPage(null); onRewrite(); }} />
          )}
        </ListCard>
        <ListCard>
          <ListRow
            kind="switch"
            icon={<Waypoints size={ICON} />}
            label={t('chat.mode.agent.label')}
            note={t('chat.mode.agent.description')}
            on={agentOn}
            onClick={() => mode.onChangeMode(agentOn ? 'chat' : 'agent')}
          />
          <ListRow kind="switch" icon={<Globe size={ICON} />} label={t('chat.capability.web.label')} on={mode.web} onClick={mode.onToggleWeb} />
          {servers.length > 0 && (
            <ListRow kind="page" icon={<Plug size={ICON} />} label={t('chat.mode.connectors.title')} value={count(servers)} onClick={() => onPage('connectors')} />
          )}
          {bases.length > 0 && (
            <ListRow kind="page" icon={<Library size={ICON} />} label={t('chat.mode.knowledge.title')} value={count(bases)} onClick={() => onPage('knowledge')} />
          )}
          {thinking.kind === 'toggle' && (
            <ListRow
              kind="switch"
              icon={<Lightbulb size={ICON} />}
              label={t('chat.thinkingMode.label')}
              on={thinking.on}
              onClick={() => setThinking(thinking.provider, !thinking.on)}
            />
          )}
          {thinking.kind === 'menu' && (
            <ListRow
              kind="page"
              icon={<Lightbulb size={ICON} />}
              label={t('chat.thinkingMode.label')}
              value={thinking.active && level ? thinkingLevelLabel(thinking.provider, level, t) : ''}
              onClick={() => onPage('thinking')}
            />
          )}
        </ListCard>
      </Stack>
    </BottomSheet>
  );
};
