import React from 'react';
import { SearchSection } from '../../FreezeWhileHidden';
import { SectionCard } from '../../components';
import { TAG_SETS } from '../../hooks/settingsSearch';
import { useYobiApiSettings } from '../../hooks/useYobiApiSettings';
import { useFlowStore } from '../../../../store/useFlowStore';
import { isWebClient } from '../../../../utils/webClient';
import { AdvancedCard } from './AdvancedCard';
import { KeyList } from './KeyList';
import { PeopleCard } from './PeopleCard';
import { PeopleReadCard } from './PeopleReadCard';
import { PhoneCard } from './PhoneCard';
import { ProgramCard } from './ProgramCard';
import { ThisDeviceCard } from './ThisDeviceCard';

interface Props {
  t: (key: string) => string;
  showSection: (tags: readonly string[]) => boolean;
  isSearching: boolean;
  sectionGap: number;
}

export const PhoneSection: React.FC<Props> = (props) => {
  if (!isWebClient()) return <ComputerCards {...props} />;
  const { t, showSection, sectionGap } = props;
  return (
    <>
      <SearchSection shown={showSection(TAG_SETS.phone)}>
        <ThisDeviceCard sectionGap={sectionGap} t={t} />
      </SearchSection>
      <SearchSection shown={showSection(TAG_SETS.people)}>
        <PeopleReadCard sectionGap={sectionGap} t={t} />
      </SearchSection>
    </>
  );
};

const ComputerCards: React.FC<Props> = ({ t, showSection, isSearching, sectionGap }) => {
  const api = useYobiApiSettings();
  const flows = useFlowStore((s) => s.flows);
  const { settings } = api;
  const on = Boolean(settings?.enabled) || isSearching;

  const card = (tags: readonly string[], content: React.ReactNode): React.ReactNode => (
    <SearchSection shown={showSection(tags)}>
      <SectionCard style={{ marginBottom: sectionGap }}>{content}</SectionCard>
    </SearchSection>
  );

  return (
    <>
      {card(TAG_SETS.phone, <PhoneCard api={api} t={t} />)}
      {settings && card(TAG_SETS.people, <PeopleCard api={api} settings={settings} t={t} />)}
      {settings && (on || settings.keys.length > 0) && card(TAG_SETS.phoneKeys, (
        <KeyList
          keys={settings.keys}
          people={settings.people}
          flows={flows}
          onRename={(id, name) => { void api.renameKey(id, name); }}
          onGrant={(id, flowId, granted) => { void api.grantFlow(id, flowId, granted); }}
          onRemove={(id) => { void api.removeKey(id); }}
          t={t}
        />
      ))}
      {settings && on && card(TAG_SETS.yobiApi, <ProgramCard api={api} t={t} />)}
      {settings && on && card(TAG_SETS.phoneAdvanced, <AdvancedCard api={api} settings={settings} isSearching={isSearching} t={t} />)}
    </>
  );
};
