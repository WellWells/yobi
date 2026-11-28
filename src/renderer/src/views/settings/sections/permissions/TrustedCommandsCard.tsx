import React, { useEffect, useState } from 'react';
import { ActionIcon, Stack, Text, Tooltip } from '@mantine/core';
import { Terminal, Trash } from 'lucide-react';
import { SearchSection } from '../../FreezeWhileHidden';
import { AppButton } from '../../../../components/AppButton';
import { WebDialog } from '../../../../components/WebDialog';
import { SectionCard, SectionTitle, SettingDivider, SettingRow } from '../../components';
import { skillsApi } from '../../../../api/electronApi';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import { trustedCommandLabel } from '../../../../../../shared/trustedCommands';
import type { TrustedCommand } from '../../../../../../shared/trustedCommands';

interface Props {
  t: (key: string) => string;
  shown: boolean;
  sectionGap: number;
}

/**
 * The programs and actions `/agent` runs without asking: its own block, shown empty too, so the
 * user can find where "Always allow" went. Added only from a command's confirmation (the desktop
 * dialog, or the owner's bot question); removed here one by one or all at once.
 */
export const TrustedCommandsCard: React.FC<Props> = ({ t, shown, sectionGap }) => {
  const [list, setList] = useState<TrustedCommand[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    let live = true;
    void skillsApi.trustedCommands().then((next) => { if (live) setList(next); });
    const off = skillsApi.onTrustedCommandsChanged((next) => setList(next));
    return () => {
      live = false;
      off();
    };
  }, []);

  return (
    <SearchSection shown={shown}>
      <SectionCard style={{ marginBottom: sectionGap }}>
        <SectionTitle
          icon={<Terminal size={15} />}
          label={t('settings.trustedCommands.title')}
          rightSection={list.length > 0 ? (
            <AppButton variant="subtle" size="xs" color="red" onClick={() => setConfirmClear(true)}>
              {t('settings.trustedCommands.clear')}
            </AppButton>
          ) : undefined}
        />
        <Stack gap={12}>
          <Text fz="var(--font-size-sm)" c="var(--text-muted)" lh={1.6}>{t('settings.trustedCommands.hint')}</Text>
          {list.length === 0 && (
            <Text fz="var(--font-size-sm)" c="dimmed" fs="italic">{t('settings.trustedCommands.empty')}</Text>
          )}
          {list.map((entry, index) => (
            <React.Fragment key={`${entry.program}\n${entry.verb}`}>
              {index > 0 && <SettingDivider my={0} />}
              <SettingRow
                label={trustedCommandLabel({ ...entry, options: [] })}
                hint={(
                  <>
                    <Text span inherit display="block">
                      {entry.options.length > 0
                        ? fillTemplate(t('settings.trustedCommands.options'), { options: entry.options.join(' ') })
                        : t('settings.trustedCommands.noOptions')}
                    </Text>
                    {/* The full path: two programs can share a name, and this is the one that runs. */}
                    <Text span inherit display="block" style={{ wordBreak: 'break-all' }}>{entry.program}</Text>
                  </>
                )}
                control={(
                  <Tooltip label={t('settings.trustedCommands.remove')} position="bottom">
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      size={30}
                      aria-label={`${t('settings.trustedCommands.remove')}: ${trustedCommandLabel(entry)}`}
                      onClick={() => { void skillsApi.removeTrustedCommand(entry).then(setList); }}
                    >
                      <Trash size={15} />
                    </ActionIcon>
                  </Tooltip>
                )}
              />
            </React.Fragment>
          ))}
        </Stack>
      </SectionCard>
      <WebDialog
        open={confirmClear}
        title={t('settings.trustedCommands.clear.title')}
        description={fillTemplate(t('settings.trustedCommands.clear.detail'), { count: String(list.length) })}
        confirmText={t('settings.trustedCommands.clear')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => {
          setConfirmClear(false);
          void skillsApi.clearTrustedCommands().then(setList);
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </SearchSection>
  );
};
