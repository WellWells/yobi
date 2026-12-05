import React from 'react';
import { SimpleGrid, Text } from '@mantine/core';
import { Link } from 'lucide-react';
import { SectionCard, SectionTitle, SettingRow, ToggleSwitch } from '../components';
import { useLinkRecognitionStore } from '../../../store/linkRecognitionStore';
import { siteLabel } from '../../../../../shared/linkSites/rows';
import type { LinkSiteId } from '../../../../../shared/linkSites/types';

interface Props {
  t: (key: string) => string;
  visible: boolean;
  sectionGap: number;
}

function siteName(site: LinkSiteId, t: (key: string) => string): string {
  return site === 'm3u8' ? t('settings.linkRecognition.m3u8') : siteLabel(site);
}

export const LinkRecognitionSetting: React.FC<Props> = ({ t, visible, sectionGap }) => {
  const state = useLinkRecognitionStore((s) => s.state);
  const loaded = useLinkRecognitionStore((s) => s.loaded);
  const toggle = useLinkRecognitionStore((s) => s.toggle);

  if (!loaded) return null;

  return (
    <SectionCard style={{ marginBottom: sectionGap, display: visible ? 'block' : 'none' }}>
      <SectionTitle icon={<Link size={15} />} label={t('settings.linkRecognition.title')} mb={4} />
      <Text fz="var(--font-size-sm)" c="dimmed" lh={1.6} mb={14}>{t('settings.linkRecognition.hint')}</Text>
      <SimpleGrid cols={2} spacing={24} verticalSpacing={10}>
        {state.sites.map(({ site, on }) => {
          const name = siteName(site, t);
          return (
            <SettingRow
              key={site}
              label={name}
              control={<ToggleSwitch checked={on} aria-label={name} onChange={() => { void toggle(site, !on); }} />}
            />
          );
        })}
      </SimpleGrid>
    </SectionCard>
  );
};
