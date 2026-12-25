import React from 'react';
import { Flex, Group, Text } from '@mantine/core';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';
import { YobiMark } from '../../config/brandIcons';
import { readLastActivity } from '../../utils/lastActivity';
import { isWebClient } from '../../utils/webClient';
import { useHandheld } from '../../hooks/useHandheld';
import { ShortcutHint } from '../ShortcutHint';
import type { ShortcutId } from '../../../../shared/shortcuts';
import { resolveGreeting } from './greeting';

export const WelcomeScreen: React.FC = () => {
  const handheld = useHandheld();
  const userNickname = useAppStore((s) => s.userNickname);
  const { t, translations, enTranslations } = useI18nStore(
    useShallow((s) => ({ t: s.t, translations: s.translations, enTranslations: s.enTranslations })),
  );

  const greeting = resolveGreeting(new Date(), userNickname.trim(), {
    t,
    has: (key) => Object.hasOwn(translations, key),
    hasFallback: (key) => Object.hasOwn(enTranslations, key),
  }, readLastActivity());

  return (
    <Flex direction={handheld ? 'column' : 'row'} align="center" justify="center" gap={handheld ? 16 : 12} px={20} pb={12}>
      {greeting && <YobiMark size={handheld ? 40 : 32} />}
      {}
      <Text
        fw={500}
        fz="var(--font-size-display)"
        lh={1.35}
        lts="-0.01em"
        c="var(--mantine-color-text)"
        ta={handheld ? 'center' : undefined}
        miw={0}
        style={{ textWrap: 'balance', overflowWrap: 'anywhere' }}
      >
        {greeting}
      </Text>
    </Flex>
  );
};

export const ShortcutRow: React.FC<{ id: ShortcutId; combo: string }> = ({ id, combo }) => {
  const t = useI18nStore((s) => s.t);
  if (!combo) return null;
  return (
    <Group gap={6} align="center" wrap="nowrap">
      <ShortcutHint combo={combo} />
      <Text fz="var(--font-size-sm)" c="dimmed">{t(`settings.shortcut.${id}`)}</Text>
    </Group>
  );
};

export const WelcomeHints: React.FC = () => {
  const hotkey = useAppStore((s) => s.hotkey);

  if (!hotkey || isWebClient()) return null;
  return (
    <Group justify="center" px={20} pt={10}>
      <ShortcutRow id="global.ask" combo={hotkey} />
    </Group>
  );
};
