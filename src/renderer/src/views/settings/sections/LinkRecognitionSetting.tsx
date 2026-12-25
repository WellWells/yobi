import React from 'react';
import { Box, SimpleGrid } from '@mantine/core';
import { Link } from 'lucide-react';
import { SectionCard, SectionNote, SectionTitle, SettingRow, ToggleSwitch } from '../components';
import { useHandheld } from '../../../hooks/useHandheld';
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

  const handheld = useHandheld();

  if (!loaded) return null;

  return (
    <SectionCard style={{ marginBottom: sectionGap, display: visible ? 'block' : 'none' }}>
      <SectionTitle
        icon={<Link size={15} />}
        label={t('settings.linkRecognition.title')}
        mb={4}
        rightSection={(
          <ToggleSwitch
            checked={state.sitesOn}
            aria-label={t('settings.linkRecognition.title')}
            onChange={() => { void toggle('sites', !state.sitesOn); }}
          />
        )}
      />
      <SectionNote above>{t('settings.linkRecognition.hint')}</SectionNote>
      <Box style={{ opacity: state.sitesOn ? 1 : 0.45 }}>
        <SimpleGrid data-setting="list" cols={handheld ? 1 : 2} spacing={24} verticalSpacing={handheld ? 0 : 10}>
          {state.sites.map(({ site, on }) => {
            const name = siteName(site, t);
            return (
              <SettingRow
                key={site}
                label={name}
                control={(
                  <ToggleSwitch
                    checked={state.sitesOn && on}
                    disabled={!state.sitesOn}
                    aria-label={name}
                    onChange={() => { void toggle(site, !on); }}
                  />
                )}
              />
            );
          })}
        </SimpleGrid>
      </Box>
    </SectionCard>
  );
};
