import React, { useState } from 'react';
import { ActionIcon, Badge, Box, Group, Stack, Text } from '@mantine/core';
import { Layers, Pencil, Plus, Trash } from 'lucide-react';
import { AtComputer, SectionCard, SectionNote, SectionTitle, StatusLine, VisibilityToggle } from '../components';
import { useHiddenSources } from '../hooks/useHiddenSources';
import { AppButton } from '../../../components/AppButton';
import { WebDialog } from '../../../components/WebDialog';
import { ByokGroupForm } from './ByokGroupForm';
import { HiddenSourceBadge, sourceNameColor } from './HiddenSourceBadge';
import type { useByokGroups } from '../hooks/useByokGroups';
import type { ByokGroupSnapshot } from '../../../../../shared/types';
import { fillTemplate } from '../../../../../shared/fillTemplate';

type ByokGroups = ReturnType<typeof useByokGroups>;

interface Props {
  byokGroups: ByokGroups;
  t: (key: string) => string;
  sectionGap: number;
}

export const ByokGroupsCard: React.FC<Props> = ({ byokGroups, t, sectionGap }) => {
  const [confirmDelete, setConfirmDelete] = useState<ByokGroupSnapshot | null>(null);
  const sources = useHiddenSources();
  const { groups, availableKeys, form } = byokGroups;
  const addingNew = form !== null && form.id === null;

  const keyName = (id: string): string =>
    availableKeys.find((key) => key.id === id)?.name ?? id;
  const hiddenNow = (id: string): boolean => sources.hidden.byokGroupIds.includes(id);
  const noKeys = availableKeys.length === 0;

  if (noKeys && groups.length === 0 && !byokGroups.formGone) return null;

  return (
    <Box>
      <SectionCard style={{ marginBottom: sectionGap }}>
        <SectionTitle icon={<Layers size={15} />} label={t('settings.byok.group.title')} />
        <SectionNote>{t('settings.byok.group.hint')}</SectionNote>

        <>
          {groups.length === 0 && !form && (
            <Text fz="var(--font-size-sm)" c="dimmed" mb={12}>
              {t('settings.byok.group.empty')}
            </Text>
          )}

          <Stack gap={0}>
            {groups.map((group, index) => {
              const editingThis = form?.id === group.id;
              return (
              <Box
                key={group.id}
                data-setting="item"
                data-mark="small"
                py={12}
                style={index > 0 ? { borderTop: '1px solid var(--mantine-color-default-border)' } : undefined}
              >
                <Group justify="space-between" align="center" wrap="nowrap" gap={12}>
                  <Group
                    gap={10}
                    align="flex-start"
                    wrap="nowrap"
                    flex={1}
                    miw={0}
                  >
                    <Box c={sourceNameColor(hiddenNow(group.id))} mt={2} style={{ flexShrink: 0 }}>
                      <Layers size={16} />
                    </Box>
                    <Stack gap={6} miw={0}>
                      <Group gap={8} wrap="nowrap" miw={0}>
                        <Text fz="var(--font-size-base)" fw={600} c={sourceNameColor(hiddenNow(group.id))} truncate>
                          {group.name}
                        </Text>
                        {hiddenNow(group.id) && <HiddenSourceBadge t={t} />}
                      </Group>
                      <Group gap={6} wrap="wrap">
                        {group.memberIds.map((id) => (
                          <Badge key={id} variant="default" size="sm">
                            {keyName(id)}
                          </Badge>
                        ))}
                      </Group>
                    </Stack>
                  </Group>

                  <Group gap={6} align="center" wrap="nowrap" style={{ flexShrink: 0 }}>
                    <AtComputer as="nothing">
                      <ActionIcon
                        variant={editingThis ? 'light' : 'default'}
                        size={30}
                        aria-label={t('settings.byok.group.edit')}
                        onClick={() => (editingThis ? byokGroups.closeForm() : byokGroups.openEdit(group))}
                      >
                        <Pencil size={14} />
                      </ActionIcon>
                      <ActionIcon
                        variant="default"
                        size={30}
                        c="var(--danger-text)"
                        aria-label={t('settings.byok.group.delete')}
                        onClick={() => setConfirmDelete(group)}
                      >
                        <Trash size={14} />
                      </ActionIcon>
                    </AtComputer>
                    <VisibilityToggle
                      label={group.name}
                      checked={!hiddenNow(group.id)}
                      blocked={!hiddenNow(group.id) && !sources.canApply({
                        ...sources.hidden,
                        byokGroupIds: [...sources.hidden.byokGroupIds, group.id],
                      })}
                      busy={sources.busy}
                      onToggle={() => sources.toggleByokGroup(group.id)}
                      t={t}
                    />
                  </Group>
                </Group>

                {editingThis && <ByokGroupForm byokGroups={byokGroups} t={t} mt={12} />}
              </Box>
              );
            })}
          </Stack>

          {byokGroups.formGone && <Box mt={12}><StatusLine tone="error">{t('settings.byok.group.gone')}</StatusLine></Box>}

          {noKeys ? (
            <Text fz="var(--font-size-sm)" c="dimmed" mt={12}>
              {t('settings.byok.group.needKeys')}
            </Text>
          ) : addingNew ? (
            <ByokGroupForm byokGroups={byokGroups} t={t} mt={groups.length > 0 ? 12 : 0} />
          ) : (
            <AtComputer as="nothing">
              <Group mt={groups.length > 0 ? 12 : 0}>
                <AppButton
                  variant="default"
                  size="xs"
                  leftSection={<Plus size={13} />}
                  onClick={byokGroups.openAdd}
                >
                  {t('settings.byok.group.add')}
                </AppButton>
              </Group>
            </AtComputer>
          )}
        </>
      </SectionCard>

      <WebDialog
        open={confirmDelete !== null}
        title={fillTemplate(t('settings.byok.group.delete.confirm.title'), { name: confirmDelete?.name ?? '' })}
        description={t('settings.byok.group.delete.confirm.detail')}
        confirmText={t('settings.byok.group.delete')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => {
          const group = confirmDelete;
          setConfirmDelete(null);
          if (group) void byokGroups.deleteGroup(group.id);
        }}
        onCancel={() => setConfirmDelete(null)}
      />
    </Box>
  );
};
