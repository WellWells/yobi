import React, { useEffect } from 'react';
import { ActionIcon, Box, Button, Group, Stack, Text, Tooltip } from '@mantine/core';
import { Menu as MMenu } from '../../AppMenu';
import { useShallow } from 'zustand/react/shallow';
import { Minus, MoveHorizontal, Plus, Type, ZoomIn } from 'lucide-react';
import { READING_FONTS, isReadingFont } from '../../../../../shared/readingPrefs';
import { useAppStore, type LayoutMode } from '../../../store/appStore';
import { previewReadingFont, useReadingStore } from '../../../store/readingStore';
import { AppSegmentedControl } from '../../AppSegmentedControl';
import { MenuSwitchItem } from '../MenuChoiceItem';
import { SUB_POSITION } from './headerMenuModel';
import { searchRowLabel } from './headerMenuSearch';

type Translate = (key: string) => string;

export interface HeaderMenuDisplayProps {
  t: Translate;
  showLayout: boolean;
  searching: boolean;
  show: (id: string) => boolean;
  onClose: () => void;
}

const ClearPreviewOnClose: React.FC = () => {
  useEffect(() => () => previewReadingFont(null), []);
  return null;
};

export const HeaderMenuDisplay: React.FC<HeaderMenuDisplayProps> = ({ t, showLayout, searching, show, onClose }) => {
  const { markdownZoom, layoutMode, setLayoutMode, zoomIn, zoomOut, zoomReset } = useAppStore(
    useShallow((s) => ({
      markdownZoom: s.markdownZoom,
      layoutMode: s.layoutMode,
      setLayoutMode: s.setLayoutMode,
      zoomIn: s.zoomInMarkdown,
      zoomOut: s.zoomOutMarkdown,
      zoomReset: s.resetMarkdownZoom,
    })),
  );
  const prefs = useReadingStore((s) => s.prefs);
  const setReadingPrefs = useReadingStore((s) => s.setReadingPrefs);

  useEffect(() => () => previewReadingFont(null), []);

  const fonts = searching ? READING_FONTS.filter((font) => show(`font.${font}`)) : READING_FONTS;
  const fontGroup = (
    <MMenu.RadioGroup
      value={prefs.font}
      onChange={(value) => { if (isReadingFont(value)) setReadingPrefs({ font: value }); }}
    >
      {fonts.map((font) => (
        <MMenu.RadioItem
          key={font}
          value={font}
          onMouseEnter={() => previewReadingFont(font)}
          onFocus={() => previewReadingFont(font)}
          {...(searching ? { onMouseLeave: () => previewReadingFont(null), onBlur: () => previewReadingFont(null) } : {})}
        >
          {searching ? searchRowLabel([t('reading.font')], t(`reading.font.${font}`)) : t(`reading.font.${font}`)}
        </MMenu.RadioItem>
      ))}
    </MMenu.RadioGroup>
  );

  const showZoom = show('zoom');
  const showLayoutControl = showLayout && show('layout');

  return (
    <>
      {searching ? (fonts.length > 0 && fontGroup) : (
        <MMenu.Sub position={SUB_POSITION}>
          <MMenu.Sub.Target>
            <MMenu.Sub.Item
              leftSection={<Type size={14} />}
              rightSection={<Text fz="var(--font-size-sm)" c="var(--text-muted)">{t(`reading.font.${prefs.font}`)}</Text>}
            >
              {t('reading.font')}
            </MMenu.Sub.Item>
          </MMenu.Sub.Target>
          <MMenu.Sub.Dropdown miw={160} onMouseLeave={() => previewReadingFont(null)}>
            <ClearPreviewOnClose />
            {fontGroup}
          </MMenu.Sub.Dropdown>
        </MMenu.Sub>
      )}

      {show('fullWidth') && (
        <MenuSwitchItem
          checked={prefs.fullWidth}
          onClick={() => setReadingPrefs({ fullWidth: !prefs.fullWidth })}
          icon={<MoveHorizontal size={14} />}
          label={t('reading.fullWidth')}
        />
      )}

      {(showZoom || showLayoutControl) && (
        <Box px={10} py={6}>
          <Stack gap={8}>
            {showZoom && (
              <Group justify="space-between" gap={10} wrap="nowrap">
                <Group gap={6} fz="var(--font-size-md)" c="dimmed" align="center" wrap="nowrap">
                  <ZoomIn size={14} />
                  {t('header.menu.zoom')}
                </Group>
                <Group gap={4} wrap="nowrap">
                  <Tooltip label={t('zoom.out')} position="top">
                    <ActionIcon variant="default" size={26} radius={6} onClick={zoomOut} aria-label={t('zoom.out')}>
                      <Minus size={13} />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label={t('zoom.reset')} position="top">
                    <Button
                      variant="subtle"
                      size="compact-xs"
                      radius={6}
                      onClick={zoomReset}
                      miw={52}
                      fw={700}
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {`${markdownZoom}%`}
                    </Button>
                  </Tooltip>
                  <Tooltip label={t('zoom.in')} position="top">
                    <ActionIcon variant="default" size={26} radius={6} onClick={zoomIn} aria-label={t('zoom.in')}>
                      <Plus size={13} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              </Group>
            )}

            {showLayoutControl && (
              <AppSegmentedControl
                value={layoutMode}
                onChange={(value) => {
                  setLayoutMode(value as LayoutMode);
                  onClose();
                }}
                options={[
                  { label: t('layout.stacked'), value: 'stacked' },
                  { label: t('layout.sideBySide'), value: 'side-by-side' },
                ]}
                size="xs"
                fullWidth
              />
            )}
          </Stack>
        </Box>
      )}

      {}
      <Text px={12} pt={2} pb={6} maw={280} fz="var(--font-size-sm)" c="var(--text-muted)">
        {t('header.menu.global')}
      </Text>
    </>
  );
};
