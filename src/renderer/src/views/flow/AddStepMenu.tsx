import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActionIcon, Box, Button, Divider, Group, NavLink, Popover, Stack, Text } from '@mantine/core';
import { Plus, Search } from 'lucide-react';
import { ShortcutHint } from '../../components/ShortcutHint';
import { TooltipTarget } from '../../components/TooltipTarget';
import { AppTextInput } from '../../components/AppTextInput';
import { BottomSheet } from '../../components/BottomSheet';
import { GroupHeader } from '../../components/GroupHeader';
import { ListCard, ListRow } from '../../components/ListCard';
import { useHandheld } from '../../hooks/useHandheld';
import { isComposingKey } from '../../utils/imeKeys';
import { SKILL_ICON } from './skills';
import { buildSkillGroups, filterSkillGroups, flattenSkillGroups } from './skillCatalog';
import type { SkillType } from '../../../../shared/types';
import styles from './AddStepMenu.module.css';

export interface AddStepMenuProps {
  position?: 'top' | 'bottom';
  t: (k: string) => string;
  onAdd: (type: SkillType) => void;
  iconLabel?: string;
  defaultOpened?: boolean;
  onClose?: () => void;
}

export const AddStepMenu: React.FC<AddStepMenuProps> = ({ position = 'bottom', t, onAdd, iconLabel, defaultOpened = false, onClose }) => {
  const handheld = useHandheld();
  const [opened, setOpened] = useState(defaultOpened);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const itemRefs = useRef<Record<string, HTMLElement | null>>({});

  const allGroups = useMemo(() => buildSkillGroups(t), [t]);
  const groups = useMemo(() => filterSkillGroups(allGroups, query), [allGroups, query]);
  const visible = useMemo(() => flattenSkillGroups(groups), [groups]);

  useEffect(() => {
    if (!opened) {
      setQuery('');
      setActiveIndex(0);
      if (!handheld) onClose?.();
    }
  }, [opened]);

  const select = (type: SkillType) => {
    onAdd(type);
    setOpened(false);
  };

  const moveActive = (delta: number) => {
    if (visible.length === 0) return;
    const next = (activeIndex + delta + visible.length) % visible.length;
    setActiveIndex(next);
    itemRefs.current[visible[next].type]?.scrollIntoView({ block: 'nearest' });
  };

  const onSearchKeyDown = (e: React.KeyboardEvent) => {
    if (isComposingKey(e.nativeEvent)) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const type = visible[activeIndex]?.type;
      if (type) select(type);
    } else if (e.key === 'Escape') {
      setOpened(false);
    }
  };

  const trigger = iconLabel ? (
    <TooltipTarget label={iconLabel} position="top" disabled={opened}>
      <ActionIcon variant="subtle" size="sm" aria-label={iconLabel} onClick={() => setOpened((o) => !o)}>
        <Plus size={14} />
      </ActionIcon>
    </TooltipTarget>
  ) : (
    <Button
      variant={position === 'top' ? 'light' : 'default'}
      size="sm"
      leftSection={<Plus size={14} />}
      fullWidth={position === 'bottom'}
      style={position === 'bottom' ? { borderStyle: 'dashed' } : undefined}
      onClick={() => setOpened((o) => !o)}
    >
      {t('flow.addStep')}
    </Button>
  );
  const search = (
    <AppTextInput
      autoFocus={!handheld}
      aria-label={t('flow.skillSearch.placeholder')}
      value={query}
      onChange={(e) => {
        setQuery(e.currentTarget.value);
        setActiveIndex(0);
      }}
      onKeyDown={onSearchKeyDown}
      placeholder={t('flow.skillSearch.placeholder')}
      leftSection={<Search size={14} />}
    />
  );
  const noMatch = <Text size="xs" c="dimmed" ta="center" py="md">{t('flow.skillSearch.noMatch')}</Text>;

  if (handheld) {
    return (
      <>
        {trigger}
        <BottomSheet opened={opened} onClose={() => setOpened(false)} onClosed={onClose} title={iconLabel ?? t('flow.addStep')} tall>
          <Stack gap="md">
            {search}
            {visible.length === 0 ? noMatch : groups.map((group) => (
              <Stack key={group.category} gap={6}>
                <Box px="md"><GroupHeader variant="plain" label={group.category} /></Box>
                <ListCard>
                  {group.items.map((skill) => (
                    <ListRow key={skill.type} icon={SKILL_ICON[skill.type]} label={skill.name} note={skill.desc} onClick={() => select(skill.type)} />
                  ))}
                </ListCard>
              </Stack>
            ))}
          </Stack>
        </BottomSheet>
      </>
    );
  }

  return (
    <Popover opened={opened} onChange={setOpened} position={position} width={360} withArrow shadow="md" trapFocus>
      <Popover.Target>{trigger}</Popover.Target>
      <Popover.Dropdown p={0}>
        <Stack gap={0}>
          <Box p={6}>{search}</Box>
          <Divider />
          <Box className={styles.scroll}>
            {visible.length === 0 ? noMatch : (
              <Stack gap={2} p={6}>
                {groups.map((group) => (
                  <Box key={group.category}>
                    <Box px={8} py={4}>
                      <GroupHeader variant="plain" label={group.category} />
                    </Box>
                    {group.items.map((skill) => {
                      const idx = visible.findIndex((v) => v.type === skill.type);
                      const active = idx === activeIndex;
                      return (
                        <NavLink
                          key={skill.type}
                          ref={(el) => {
                            itemRefs.current[skill.type] = el;
                          }}
                          active={active}
                          onClick={() => select(skill.type)}
                          onMouseEnter={() => setActiveIndex(idx)}
                          leftSection={SKILL_ICON[skill.type]}
                          label={skill.name}
                          description={skill.desc}
                          styles={{ root: { borderRadius: 'var(--mantine-radius-md)' } }}
                        />
                      );
                    })}
                  </Box>
                ))}
              </Stack>
            )}
          </Box>
          <Divider data-key-hint="" />
          <Group gap={6} justify="center" py={4} data-key-hint="">
            <ShortcutHint combo="Enter" />
            <Text size="xs" c="dimmed">{t('flow.skillSearch.hint.add')}</Text>
            <Text size="xs" c="dimmed">·</Text>
            <ShortcutHint combo="Escape" />
            <Text size="xs" c="dimmed">{t('flow.skillSearch.hint.close')}</Text>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
};
