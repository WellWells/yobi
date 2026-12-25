import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Box, Group, Loader, Stack, Text } from '@mantine/core';
import { Sparkles, TriangleExclamationPoint } from 'lucide-react';
import { knowledgeApi } from '../../api/electronApi';
import { AiModelMenu } from '../../components/AiModelMenu';
import { AppButton } from '../../components/AppButton';
import { GroupHeader } from '../../components/GroupHeader';
import { useProviderModels } from '../../hooks/useProviderModels';
import { llmProviderLabel } from '../../utils/modelName';
import { knowledgeCutLabel } from '../../../../shared/knowledgeStatus';
import type { KnowledgeCut, KnowledgeFile, KnowledgeFileDetail as Detail } from '../../../../shared/knowledgeStatus';
import { parseKbNote } from '../../../../shared/kbNote';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { AppSegmentedControl } from '../../components/AppSegmentedControl';
import { KB_PANEL_INSET, KnowledgeFilePanel } from './KnowledgeFilePanel';
import { KnowledgeFilePreview } from './KnowledgeFilePreview';
import { knowledgeSummaryStatus } from './knowledgeFileRows';
import type { KnowledgeRowAnalysis } from './knowledgeFileRows';

const TEXT_STYLE: React.CSSProperties = { whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.6 };

function CutLine({ cut, summary = false, t }: { cut: KnowledgeCut; summary?: boolean; t: (key: string) => string }): React.ReactElement {
  const { key, vars } = knowledgeCutLabel(cut, summary);
  return (
    <Group gap={6} wrap="nowrap" c="var(--warning-text)">
      <TriangleExclamationPoint size={13} style={{ flexShrink: 0 }} />
      <Text fz="var(--font-size-xs)" c="var(--warning-text)">{fillTemplate(t(key), vars)}</Text>
    </Group>
  );
}

function FactLine({ fact }: { fact: string }): React.ReactElement {
  const cut = fact.search(/[:：]/);
  if (cut <= 0) return <Text fz="var(--font-size-sm)">{fact}</Text>;
  return (
    <Group gap={8} wrap="nowrap" align="baseline">
      <Text fz="var(--font-size-sm)" c="var(--text-muted)" style={{ flexShrink: 0 }}>{fact.slice(0, cut)}</Text>
      <Text fz="var(--font-size-sm)" style={{ wordBreak: 'break-word' }}>{fact.slice(cut + 1).trim()}</Text>
    </Group>
  );
}

export interface KnowledgeFileViewsProps {
  kbId: string;
  file: KnowledgeFile;
  analysis: KnowledgeRowAnalysis | undefined;
  onAnalyze: (rels: string[], model: string) => void;
  onClear: (rels: string[]) => void;
  width: number;
  handheld?: boolean;
  t: (key: string) => string;
}

type PanelTab = 'preview' | 'guide';

export const KnowledgeFileViews: React.FC<KnowledgeFileViewsProps> = ({ kbId, file, analysis, onAnalyze, onClear, width, handheld = false, t }) => {
  const [tab, setTab] = useState<PanelTab>('preview');
  const words = handheld ? 'var(--reading-size)' : 'var(--font-size-sm)';
  const [detail, setDetail] = useState<Detail | null>(null);
  const { extraModels } = useProviderModels(detail?.aiModel);
  const status = knowledgeSummaryStatus(file, analysis);
  const busy = status === 'running' || status === 'queued';
  const note = useMemo(() => (detail?.ai ? parseKbNote(detail.ai) : null), [detail?.ai]);

  useEffect(() => {
    let live = true;
    void knowledgeApi.fileDetail(kbId, file.path).then((result) => { if (live) setDetail(result); }, () => undefined);
    return () => { live = false; };
  }, [kbId, file.path, file.mtime, file.read, file.ai?.at]);

  const modelLabel = llmProviderLabel(detail?.aiModel, extraModels);
  const analyzeButton = (
    <AiModelMenu menuLabel={t('kb.analyze.menu.one')} onPick={(url) => onAnalyze([file.path], url)} disabled={busy}>
      <AppButton size="compact-xs" variant="subtle" leftSection={<Sparkles size={12} />} loading={busy}>
        {detail?.ai ? t('kb.analyze.again') : t('kb.analyze.action')}
      </AppButton>
    </AiModelMenu>
  );

  return (
    <>
      <Box px={handheld ? 0 : 14} pb={10}>
        <AppSegmentedControl
          quiet
          size={handheld ? 'sm' : 'xs'}
          value={tab}
          onChange={(value) => setTab(value === 'guide' ? 'guide' : 'preview')}
          options={[
            { value: 'preview', label: t('kb.page.tab.preview') },
            { value: 'guide', label: t('kb.page.guide') },
          ]}
        />
      </Box>

      <Box flex={1} px={handheld ? 0 : 14} pb={14} style={handheld ? undefined : { overflowY: 'auto' }}>
        {tab === 'preview' ? (
          <KnowledgeFilePreview kbId={kbId} file={file} text={detail?.text || note?.fullText || ''} width={width} t={t} />
        ) : !detail ? (
          <Loader size="sm" />
        ) : (
          <Stack gap={16}>
            {analysis?.state === 'failed' && analysis.error && (
              <Alert color="var(--mantine-color-error)" variant="light" icon={<TriangleExclamationPoint size={16} />}>
                {analysis.error}
              </Alert>
            )}

            <Stack
              gap={10}
              p={14}
              style={{ background: 'var(--mantine-color-default)', border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--mantine-radius-md)' }}
            >
              <Group justify="space-between" wrap="nowrap">
                <Text fw={600} fz="var(--font-size-md)">{t('kb.page.guide')}</Text>
                <Group gap={4} wrap="nowrap">
                  {analyzeButton}
                  {detail.ai && !busy && (
                    <AppButton size="compact-xs" variant="subtle" color="red" onClick={() => onClear([file.path])}>
                      {t('kb.analyze.clear')}
                    </AppButton>
                  )}
                </Group>
              </Group>
              {file.ai?.stale && (
                <Alert color="var(--mantine-color-warning)" variant="light" icon={<TriangleExclamationPoint size={16} />}>
                  {t('kb.page.summaryStale')}
                </Alert>
              )}
              {!detail.ai ? (
                <Text fz="var(--font-size-sm)" c="var(--text-muted)" style={TEXT_STYLE}>{t('kb.page.guideNone')}</Text>
              ) : !note ? (
                <Text fz={words} style={TEXT_STYLE}>{detail.ai}</Text>
              ) : (
                <>
                  {note.summary && <Text fz={words} style={TEXT_STYLE}>{note.summary}</Text>}
                  {note.topics.length > 0 && (
                    <Group gap={6}>
                      {note.topics.map((topic) => <Badge key={topic} variant="default" size="lg">{topic}</Badge>)}
                    </Group>
                  )}
                  {note.facts.length > 0 && (
                    <Stack gap={4}>
                      <GroupHeader variant="plain" label={t('kb.page.keyFacts')} />
                      {note.facts.map((fact) => <FactLine key={fact} fact={fact} />)}
                    </Stack>
                  )}
                </>
              )}
              {modelLabel && detail.ai && (
                <Text fz="var(--font-size-xs)" c="var(--text-muted)">{fillTemplate(t('kb.page.guideBy'), { model: modelLabel })}</Text>
              )}
              {}
              {detail.ai && detail.aiCut && <CutLine cut={detail.aiCut} summary t={t} />}
            </Stack>

            <Stack gap={6}>
              <GroupHeader variant="plain" label={t(file.read === 'ocr' ? 'kb.page.ocrText' : file.read === 'ocrPartial' ? 'kb.page.ocrPartialText' : 'kb.page.ownText')} />
              {detail.cut && <CutLine cut={detail.cut} t={t} />}
              {detail.text || note?.fullText ? (
                <Text fz={words} c="var(--text-secondary)" style={TEXT_STYLE}>{detail.text || note?.fullText}</Text>
              ) : (
                <Text fz="var(--font-size-sm)" c="var(--text-muted)">
                  {file.read === 'pending' ? t('kb.page.reading') : t('kb.page.noText')}
                </Text>
              )}
            </Stack>
          </Stack>
        )}
      </Box>
    </>
  );
};

interface KnowledgeFileDetailProps extends Omit<KnowledgeFileViewsProps, 'handheld'> {
  onClose: () => void;
  covers: boolean;
  onResize: (width: number, done: boolean) => void;
}

export const KnowledgeFileDetailPanel: React.FC<KnowledgeFileDetailProps> = ({ onClose, width, covers, onResize, ...views }) => {
  const { kbId, file, t } = views;
  return (
    <KnowledgeFilePanel
      rel={file.path}
      width={width}
      covers={covers}
      onResize={onResize}
      onOpenFile={() => { void knowledgeApi.openFile(kbId, file.path); }}
      onClose={onClose}
      t={t}
    >
      <KnowledgeFileViews {...views} width={width - KB_PANEL_INSET} />
    </KnowledgeFilePanel>
  );
};
