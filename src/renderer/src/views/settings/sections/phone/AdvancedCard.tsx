import React, { useState } from 'react';
import { Box, Collapse, Stack } from '@mantine/core';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import { AppNumberInput } from '../../../../components/AppNumberInput';
import type { YobiApiSnapshot } from '../../../../../../shared/yobiApi';
import { SelectDropdown, SettingRow } from '../../components';
import type { YobiApiSettings } from '../../hooks/useYobiApiSettings';
import { BotDefaultModelSetting } from '../BotDefaultModelSetting';
import { Plain } from './parts';
import { addressOptions } from './phoneSettingsView';

interface Props {
  api: YobiApiSettings;
  settings: YobiApiSnapshot;
  isSearching: boolean;
  t: (key: string) => string;
}

const PORT_MIN = 1_024;
const PORT_MAX = 65_535;

export const AdvancedCard: React.FC<Props> = ({ api, settings, isSearching, t }) => {
  const [unfolded, setUnfolded] = useState(false);
  const open = unfolded || isSearching;

  return (
    <>
      <AppButton
        variant="subtle"
        size="compact-sm"
        ml={-8}
        leftSection={open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        onClick={() => setUnfolded(!open)}
        aria-expanded={open}
      >
        {t('settings.api.advanced')}
      </AppButton>
      <Collapse expanded={open}>
        <Stack gap={12} pt={10}>
          <SettingRow
            label={t('settings.api.address')}
            hint={t('settings.api.address.hint')}
            alignStart
            control={(
              <Box w={320}>
                <SelectDropdown
                  aria-label={t('settings.api.address')}
                  value={settings.host}
                  options={addressOptions(settings, t)}
                  onChange={(host) => { void api.setServer({ host }); }}
                  disabled={api.busy}
                />
              </Box>
            )}
          />
          <SettingRow
            label={t('settings.api.port')}
            hint={t('settings.api.port.hint')}
            control={(
              <Box w={110}>
                <AppNumberInput
                  key={settings.port}
                  aria-label={t('settings.api.port')}
                  defaultValue={settings.port}
                  min={PORT_MIN}
                  max={PORT_MAX}
                  allowDecimal={false}
                  hideControls
                  disabled={api.busy}
                  onBlur={(event) => {
                    const typed = Number(event.currentTarget.value);
                    const port = Math.min(PORT_MAX, Math.max(PORT_MIN, typed));
                    if (typed && port !== settings.port) void api.setServer({ port });
                  }}
                />
              </Box>
            )}
          />
          <BotDefaultModelSetting
            value={{ targetUrl: settings.targetUrl }}
            busy={api.busy}
            hint={t('settings.api.model.hint')}
            onUpdate={({ targetUrl }) => { if (targetUrl !== undefined) void api.setModel(targetUrl); }}
            t={t}
          />
          <Plain>{t('settings.api.scope')}</Plain>
        </Stack>
      </Collapse>
    </>
  );
};
