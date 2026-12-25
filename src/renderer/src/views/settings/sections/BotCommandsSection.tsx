import React from 'react';
import { SearchSection } from '../FreezeWhileHidden';
import { Sparkles, Waypoints } from 'lucide-react';
import { AtComputer, SectionCard, SectionNote, SectionTitle, SettingDivider } from '../components';
import { BotAskTtlSetting } from './BotAskTtlSetting';
import { ImageCompressionField } from '../../flow/skills/ImageCompressionField';
import { BotProviderCommands } from './BotProviderCommands';
import { BotBuiltinCommands } from './BotBuiltinCommands';
import { TAG_SETS } from '../hooks/useSettingsNav';
import type { useBotCommands } from '../hooks/useBotCommands';
import type { BotRoster } from './botPermissionsView';

type BotCommands = ReturnType<typeof useBotCommands>;

interface Props {
  botCommands: BotCommands;
  anyBotEnabled: boolean;
  roster: BotRoster;
  t: (key: string) => string;
  showSection: (tags: readonly string[], category: 'bots') => boolean;
  isSearching: boolean;
  sectionGap: number;
}

export const BotCommandsSection: React.FC<Props> = ({
  botCommands, anyBotEnabled, roster, t, showSection, isSearching, sectionGap,
}) => (
  <SearchSection shown={showSection(TAG_SETS.bots, 'bots') && (anyBotEnabled || isSearching)}>
    <SectionCard style={{ marginBottom: sectionGap }}>
      <SectionTitle icon={<Sparkles size={15} />} label={t('settings.bot.commands.title')} />
      <SectionNote mb={10}>{t('settings.bot.commands.hint')}</SectionNote>

      {botCommands.providerCommands && (
        <AtComputer>
          <BotProviderCommands
            providerCommands={botCommands.providerCommands}
            byokCommands={botCommands.byokCommands}
            busy={botCommands.botCommandsBusy}
            onUpdate={(provider, patch) => { void botCommands.handleUpdateProviderCommand(provider, patch); }}
            onToggleByok={(id, enabled) => { void botCommands.handleToggleByokCommand(id, enabled); }}
            t={t}
          />
        </AtComputer>
      )}
    </SectionCard>

    <SectionCard style={{ marginBottom: sectionGap }}>
      <SectionTitle icon={<Waypoints size={15} />} label={t('settings.bot.builtin.title')} />
      <SectionNote mb={10}>{t('settings.bot.builtin.hint')}</SectionNote>

      <AtComputer>
        {botCommands.builtinCommands && (
          <BotBuiltinCommands
            builtinCommands={botCommands.builtinCommands}
            busy={botCommands.botCommandsBusy}
            onUpdate={(key, patch) => { void botCommands.handleUpdateBuiltinCommand(key, patch); }}
            roster={roster}
            t={t}
          />
        )}

        {}
        <SettingDivider my={16} />
        <BotAskTtlSetting botCommands={botCommands} t={t} />
        <SettingDivider my={16} />
        <ImageCompressionField
          global
          t={t}
          disabled={botCommands.botCommandsBusy || !botCommands.builtinCommands}
          value={botCommands.builtinCommands?.imageCompression}
          onChange={(imageCompression) => { void botCommands.handleImageOptions({ imageCompression }); }}
        />
      </AtComputer>
    </SectionCard>
  </SearchSection>
);
