import React, { createContext, useContext, useRef, useState } from 'react';
import { Group, HoverCard, Stack, Text } from '@mantine/core';
import type { ExtraProps } from 'react-markdown';
import { citationHost, citationSite, parseCitationSources } from '../../../../shared/citations';
import { ExternalLink } from '../../utils/markdownConfig';
import { CITATION_RUN_CLASS } from '../../utils/citationChips';
import { useHandheld } from '../../hooks/useHandheld';
import { useI18nStore } from '../../store/i18nStore';
import { BottomSheet } from '../BottomSheet';
import { ListCard } from '../ListCard';
import { SiteMonogram } from '../SiteMonogram';

export const CitationTitlesContext = createContext<ReadonlyMap<string, string>>(new Map());

export interface ChipSource {
  url: string;
  title: string;
  site: string;
}

function sourceKey(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

export function citationTitles(markdown: string): ReadonlyMap<string, string> {
  return new Map(parseCitationSources(markdown).map((source) => [sourceKey(source.url), source.title]));
}

export function chipSources(urls: readonly string[], titles: ReadonlyMap<string, string>): ChipSource[] {
  return [...new Set(urls)].map((url) => ({ url, title: titles.get(sourceKey(url))?.trim() || citationHost(url), site: citationSite(url) }));
}

const OPEN_DELAY_MS = 150;
const CLOSE_DELAY_MS = 120;
const CARD_WIDTH = 280;
const MAX_LABEL_SITE_CHARS = 20;

function chipLabel(sources: ChipSource[]): string {
  const { site } = sources[0];
  const name = site.length > MAX_LABEL_SITE_CHARS ? `${site.slice(0, MAX_LABEL_SITE_CHARS - 1)}…` : site;
  return sources.length > 1 ? `${name} +${sources.length - 1}` : name;
}

function CitationChip({ sources, text }: { sources: ChipSource[]; text: string }) {
  const [first] = sources;
  const label = chipLabel(sources);
  const chip = useRef<HTMLAnchorElement>(null);
  const fromChip = (): void => {
    setListed(false);
    chip.current?.focus({ preventScroll: true });
  };
  const t = useI18nStore((s) => s.t);
  const handheld = useHandheld();
  const [listed, setListed] = useState(false);
  const listSources = handheld && sources.length > 1
    ? (event: React.MouseEvent): void => {
      event.preventDefault();
      setListed(true);
    }
    : undefined;
  const link = (
    <ExternalLink ref={chip} href={first.url} className="md-cite" data-label={label} aria-label={sources.map((source) => `${source.site}: ${source.title}`).join(' · ')} {...(listSources ? { onClick: listSources } : {})}>
      <Text span inherit className="md-cite-text">{text}</Text>
    </ExternalLink>
  );
  const rows = sources.map((source) => (
    <ExternalLink key={source.url} href={source.url} className="md-cite-row" title={source.url} onClick={fromChip}>
      <Text fz={handheld ? 'var(--reading-size)' : 'var(--font-size-sm)'} c="var(--text-primary)" lineClamp={2}>{source.title}</Text>
      <Group gap={6} wrap="nowrap" mt={4}>
        <SiteMonogram url={source.url} />
        <Text fz={handheld ? 'var(--font-size-sm)' : 'var(--font-size-xs)'} c="var(--text-muted)" truncate>{source.site}</Text>
      </Group>
    </ExternalLink>
  ));
  if (handheld) {
    return (
      <>
        {link}
        {sources.length > 1 && <BottomSheet opened={listed} onClose={() => setListed(false)} title={t('chat.selection.sources')}><ListCard>{rows}</ListCard></BottomSheet>}
      </>
    );
  }
  return (
    <HoverCard openDelay={OPEN_DELAY_MS} closeDelay={CLOSE_DELAY_MS} position="top" width={CARD_WIDTH} shadow="md">
      <HoverCard.Target>{link}</HoverCard.Target>
      <HoverCard.Dropdown p={4}><Stack gap={0}>{rows}</Stack></HoverCard.Dropdown>
    </HoverCard>
  );
}

function hastString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export const CitationRun: React.FC<React.ComponentPropsWithoutRef<'cite'> & ExtraProps> = ({ node, children, ...props }) => {
  const titles = useContext(CitationTitlesContext);
  const classes = node?.properties.className;
  const isRun = Array.isArray(classes) && classes.includes(CITATION_RUN_CLASS);
  const urls = hastString(node?.properties.dataHrefs).split('\n').filter(Boolean);
  if (!isRun || urls.length === 0) return <cite {...props}>{children}</cite>;
  return <CitationChip sources={chipSources(urls, titles)} text={hastString(node?.properties.dataText)} />;
};
