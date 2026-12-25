import React, { useState } from 'react';
import { ActionIcon, Badge, Group, Stack, Text } from '@mantine/core';
import { Menu } from '../../../../components/AppMenu';
import { Copy, EllipsisVertical, ListChecks, Pencil, Puzzle, RefreshCw, RotateCcwClock } from 'lucide-react';
import type { AgentSkillView, BundledSkillChange } from '../../../../../../shared/agentSkills';
import { formatCardTime } from '../../../../../../shared/captureCard';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import { skillsApi } from '../../../../api/electronApi';
import { useCopyFeedback } from '../../../../hooks/useCopyFeedback';
import { useI18nStore } from '../../../../store/i18nStore';
import { joinSentences } from '../../../../utils/joinSentences';
import { AppButton } from '../../../../components/AppButton';
import { TooltipTarget } from '../../../../components/TooltipTarget';
import { WebDialog } from '../../../../components/WebDialog';
import { Z_POPOVER } from '../../../../config/zLayers';
import { SectionCard, SectionNote, SectionTitle, SettingRow, StatusLine, ToggleSwitch } from '../../components';
import { IMAGE_OPTIMIZATION_SKILL } from '../../../../../../shared/imageTools';
import { SkillTokens } from './SkillTokens';
import { bundledSkillName } from './skillText';

interface Props {
  skills: AgentSkillView[];
  t: (key: string) => string;
  sectionGap: number;
  onToggle: (skill: AgentSkillView) => void;
  onEdit: (skill: AgentSkillView, test?: boolean) => void;
}

function versionLabel(t: Props['t'], version?: string): string {
  return version ? fillTemplate(t('settings.skills.bundled.shortVersion'), { version }) : t('settings.skills.bundled.unversioned');
}

interface BuiltInRowProps {
  title: string;
  version: string;
  description: string;
  usage: string;
  t: Props['t'];
  checked: boolean;
  disabled: boolean;
  onChange: () => void;
  menuDisabled?: boolean;
  menu: React.ReactNode;
  children: React.ReactNode;
}

function BuiltInRow({ title, version, description, usage, t, checked, disabled, onChange, menuDisabled, menu, children }: BuiltInRowProps) {
  return (
    <Stack gap={6} data-setting="item">
      <SettingRow
        label={(
          <>
            <span>{title}</span>
            <Badge
              component="span"
              variant="default"
              size="sm"
              ms={6}
              style={{ display: 'inline-flex', verticalAlign: 'middle' }}
              title={fillTemplate(t('settings.skills.bundled.version'), { version })}
            >
              {version}
            </Badge>
          </>
        )}
        hint={description}
        alignStart
        control={(
          <Group gap={4} wrap="nowrap">
            <ToggleSwitch checked={checked} disabled={disabled} onChange={onChange} aria-label={title} />
            <Menu position="bottom-end" withinPortal zIndex={Z_POPOVER}>
              <Menu.Target>
                <TooltipTarget label={t('common.moreActions')}>
                  <ActionIcon variant="subtle" size={30} aria-label={`${title} · ${t('common.moreActions')}`} disabled={menuDisabled}>
                    <EllipsisVertical size={15} />
                  </ActionIcon>
                </TooltipTarget>
              </Menu.Target>
              <Menu.Dropdown>{menu}</Menu.Dropdown>
            </Menu>
          </Group>
        )}
      />
      <Text fz="var(--font-size-sm)" c="var(--text-muted)" lh={1.6}>{usage}</Text>
      {children}
    </Stack>
  );
}

const IMAGE_EXAMPLES = ['/image compress', '/image compress max', '/image compress 500KB', '/image resize 1200', '/image convert webp', '/image formats'];

export const BundledSkillsCard: React.FC<Props> = ({ skills, t, sectionGap, onToggle, onEdit }) => {
  const locale = useI18nStore((s) => s.locale);
  const { copied, copy } = useCopyFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<{ change: BundledSkillChange; title: string; version: string } | null>(null);
  const [error, setError] = useState('');

  const apply = async (change: BundledSkillChange): Promise<void> => {
    setBusy(change.name);
    setError('');
    try {
      const result = await skillsApi.restoreBundled(change);
      if (!result.ok) setError(t('settings.skills.bundled.failed'));
    } catch {
      setError(t('settings.skills.bundled.failed'));
    } finally {
      setBusy(null);
    }
  };

  const request = (skill: AgentSkillView, revision?: string): void => {
    const bundle = skill.bundled;
    if (!bundle) return;
    const change = { name: skill.name, ...(revision ? { revision } : {}) };
    if (!bundle.installed) {
      void apply(change);
      return;
    }
    const version = revision ? bundle.revisions.find((entry) => entry.id === revision)?.version : bundle.availableVersion;
    setPending({ change, title: bundledSkillName(skill, t), version: versionLabel(t, version) });
  };

  if (skills.length === 0) return null;
  return (
    <SectionCard style={{ marginBottom: sectionGap }}>
      <SectionTitle icon={<Puzzle size={15} />} label={t('settings.skills.bundled.title')} />
      <SectionNote>{joinSentences(t('settings.skills.bundled.hint'), t('settings.skills.tokens.hint'))}</SectionNote>
      <Stack gap={14}>
        {skills.map((skill) => {
          const bundle = skill.bundled!;
          const image = skill.name === IMAGE_OPTIMIZATION_SKILL;
          const title = bundledSkillName(skill, t);
          return (
            <BuiltInRow
              key={skill.name}
              title={title}
              version={versionLabel(t, bundle.currentVersion)}
              description={t(`settings.skills.bundled.${bundle.interfaceId}.description`)}
              usage={t(`settings.skills.bundled.${bundle.interfaceId}.usage`)}
              t={t}
              checked={skill.enabled && bundle.installed}
              disabled={!bundle.installed || busy !== null}
              onChange={() => onToggle(skill)}
              menuDisabled={busy !== null}
              menu={(
                <>
                  {image ? (
                    <>
                      <Menu.Label>{t('imageTools.copyCommand')}</Menu.Label>
                      {IMAGE_EXAMPLES.map((command) => (
                        <Menu.Item key={command} leftSection={<Copy size={14} />} onClick={() => { void copy(command); }}>
                          {command}
                        </Menu.Item>
                      ))}
                      <Menu.Divider />
                    </>
                  ) : (
                    <>
                      <Menu.Item leftSection={<Pencil size={14} />} disabled={!bundle.installed} onClick={() => onEdit(skill)}>{t('settings.skills.edit')}</Menu.Item>
                      <Menu.Item leftSection={<ListChecks size={14} />} disabled={!bundle.installed} onClick={() => onEdit(skill, true)}>{t('settings.skills.test')}</Menu.Item>
                    </>
                  )}
                  <Menu.Item leftSection={<RefreshCw size={14} />} onClick={() => request(skill)}>{t('settings.skills.bundled.restore')}</Menu.Item>
                  {bundle.revisions.length > 0 && <Menu.Divider />}
                  {bundle.revisions.length > 0 && <Menu.Label>{t('settings.skills.bundled.history')}</Menu.Label>}
                  {bundle.revisions.map((revision) => (
                    <Menu.Item key={revision.id} leftSection={<RotateCcwClock size={14} />} onClick={() => request(skill, revision.id)}>
                      {fillTemplate(t('settings.skills.bundled.previous'), {
                        version: versionLabel(t, revision.version),
                        date: formatCardTime(revision.createdAt, locale),
                      })}
                    </Menu.Item>
                  ))}
                </>
              )}
            >
              <SkillTokens tokens={skill.tokens} t={t} />
              {image && copied && <StatusLine tone="success">{t('common.copied')}</StatusLine>}
              {(!bundle.installed || bundle.updateAvailable) && (
                <Group gap={6} wrap="wrap">
                  {bundle.updateAvailable && <Badge variant="light" size="sm">{fillTemplate(t('settings.skills.bundled.available'), { version: versionLabel(t, bundle.availableVersion) })}</Badge>}
                  <AppButton variant="default" size="xs" loading={busy === skill.name} disabled={busy !== null && busy !== skill.name} onClick={() => request(skill)}>
                    {bundle.installed ? t('settings.skills.bundled.update') : t('settings.skills.bundled.restore')}
                  </AppButton>
                </Group>
              )}
              {!bundle.installed && <StatusLine tone="warning">{t('settings.skills.bundled.missing')}</StatusLine>}
              {bundle.modified && <StatusLine tone="warning">{t('settings.skills.bundled.modified')}</StatusLine>}
            </BuiltInRow>
          );
        })}
        {error && <StatusLine tone="error">{error}</StatusLine>}
      </Stack>
      <WebDialog
        open={pending !== null}
        title={t('settings.skills.bundled.confirmTitle')}
        description={fillTemplate(t('settings.skills.bundled.confirmDetail'), { name: pending?.title ?? '', version: pending?.version ?? '' })}
        confirmText={t('settings.skills.bundled.confirm')}
        cancelText={t('dialog.cancel')}
        onConfirm={() => {
          const change = pending?.change;
          setPending(null);
          if (change) void apply(change);
        }}
        onCancel={() => setPending(null)}
      />
    </SectionCard>
  );
};
