import { useEffect, useRef, useState } from 'react';
import { Group, Stack } from '@mantine/core';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { lineAccountName } from '../../../../../shared/lineAccountName';
import type { BotAudienceGroup, LinePairedUser, LineSelfTargetListResult } from '../../../../../shared/types';
import { lineApi, type LineImageRelay } from '../../../api/electronApi';
import { AppButton } from '../../../components/AppButton';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { StatusLine } from '../../../components/StatusLine';
import { WebDialog } from '../../../components/WebDialog';
import { useLinePcStore } from '../../../store/useLinePcStore';
import { SettingRow } from '../components';

interface Props {
  officialName: string;
  running: boolean;
  paired: LinePairedUser[];
  groups: BotAudienceGroup[];
  t: (key: string) => string;
}

interface Option {
  value: string;
  label: string;
}

type PcList = Extract<LineSelfTargetListResult, { ok: true }>;

function distinct(options: Option[]): Option[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const option of options) {
    const key = option.label.normalize('NFKC').toLowerCase();
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return options.filter(({ label }) => !duplicates.has(label.normalize('NFKC').toLowerCase()));
}

export function relayChoices({ paired, groups, t }: Pick<Props, 'paired' | 'groups' | 't'>, list: PcList | null) {
  const sourceOptions = [
    ...paired.map((user) => ({ id: user.userId, name: user.displayName, group: false })),
    ...groups.filter((group) => !group.pending && group.reachability === 'ok')
      .map((group) => ({ id: group.id, name: group.title, group: true })),
  ].flatMap(({ id, name, group }) => {
    if (!id || !name?.trim() || name.trim() === id) return [];
    return [{ value: id, label: `${name.trim()} · ${t(group ? 'settings.bot.group.title' : 'settings.bot.users.private')}` }];
  });
  const targetOptions = list?.targets.flatMap(({ id, type, name, sendable }) => {
    if (!list.ownId || !id || id === list.ownId || sendable !== 'ready' || !name.trim() || name.trim() === id) return [];
    if (type !== 'group' && type !== 'personal') return [];
    return [{ value: id, label: `${name.trim()} · ${t(type === 'group' ? 'settings.bot.group.title' : 'settings.line.relay.friend')}` }];
  }) ?? [];
  return { sources: distinct(sourceOptions), targets: distinct(targetOptions) };
}

export function LineImageRelays(props: Props) {
  const { t, running, officialName } = props;
  const off = useLinePcStore((state) => state.off);
  const [relays, setRelays] = useState<LineImageRelay[]>([]);
  const [pc, setPc] = useState<PcList | null>(null);
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const ready = running && Boolean(officialName) && !off;
  const { sources, targets } = relayChoices(props, pc);
  const sourcesKey = sources.map(({ value }) => value).join(',');
  const revision = useRef(0);

  useEffect(() => {
    const request = ++revision.current;
    void lineApi.imageRelays().then((items) => {
      if (revision.current === request) setRelays(items);
    }).catch(() => { if (revision.current === request) setError(t('settings.line.relay.failed')); });
    return () => { revision.current++; };
  }, [t, ready, sourcesKey]);

  const reset = (): void => {
    setConfirm(false);
    setPc(null);
    setSource('');
    setTarget('');
    setError('');
  };

  const load = async (): Promise<void> => {
    reset();
    setBusy(true);
    try {
      const result = await lineApi.listSelfTargets('pc');
      if (!result.ok) setError(result.message);
      else if (!result.ownId || !result.ownName.trim() || result.ownName === result.ownId) setError(t('settings.line.relay.unavailable'));
      else setPc(result);
    } catch {
      setError(t('settings.line.relay.failed'));
    } finally {
      setBusy(false);
    }
  };

  const update = async (change: LineImageRelay): Promise<void> => {
    setConfirm(false);
    setBusy(true);
    setError('');
    try {
      const next = await lineApi.imageRelays(change);
      revision.current++;
      setRelays(next);
      const current = next.find((entry) => entry.source === change.source);
      if (change.target ? current?.target !== change.target || current.owner !== change.owner : current) {
        setError(t('settings.line.relay.failed'));
        return;
      }
      reset();
    } catch {
      setError(t('settings.line.relay.failed'));
    } finally {
      setBusy(false);
    }
  };

  const selectedSource = sources.find((option) => option.value === source);
  const selectedTarget = targets.find((option) => option.value === target);
  const recipient = pc?.targets.find((entry) => entry.id === target);
  const candidate = ready && pc && selectedSource && selectedTarget && recipient
    ? { source, target, owner: pc.ownId, name: recipient.name }
    : null;
  const owner = pc ? lineAccountName({ kind: 'pc', label: pc.ownName, name: '', email: '' }, t) : '';

  return (
    <Stack gap={10}>
      <SettingRow
        label={t('settings.line.relay.title')}
        hint={t('settings.line.relay.hint')}
        control={(
          <AppButton size="compact-sm" variant="default" disabled={!ready} loading={busy} onClick={() => { void load(); }}>
            {t(pc ? 'settings.line.account.refresh' : 'settings.line.relay.add')}
          </AppButton>
        )}
      />
      {relays.map((relay) => (
        <SettingRow
          key={relay.source}
          sub
          label={sources.find((item) => item.value === relay.source)?.label ?? t('settings.bot.chat.untitled')}
          hint={fillTemplate(t('settings.line.relay.active'), { name: relay.name })}
          control={(
            <AppButton size="compact-sm" variant="subtle" color="red" disabled={busy}
              onClick={() => { void update({ ...relay, target: '' }); }}>
              {t('settings.line.relay.remove')}
            </AppButton>
          )}
        />
      ))}
      {!ready && <StatusLine tone="warning">{t('settings.line.relay.unavailable')}</StatusLine>}
      {error && <StatusLine tone="error">{error}</StatusLine>}
      {ready && pc && (
        <>
          <SelectDropdown
            label={fillTemplate(t('settings.line.relay.source'), { name: officialName })}
            placeholder={t('settings.line.relay.pick')}
            value={source || null}
            searchable
            disabled={busy}
            options={sources}
            onChange={(value) => { setSource(value); setTarget(''); setConfirm(false); }}
          />
          <SelectDropdown
            label={fillTemplate(t('settings.line.relay.target'), { name: owner })}
            placeholder={t('flow.recipient.lineSelf.pick')}
            value={target || null}
            searchable
            disabled={!selectedSource || busy}
            options={targets}
            onChange={(value) => { setTarget(value); setConfirm(false); }}
          />
          <StatusLine tone="warning">{t('settings.line.relay.warning')}</StatusLine>
          <Group justify="flex-end">
            <AppButton size="sm" variant="default" disabled={busy} onClick={reset}>{t('dialog.cancel')}</AppButton>
            <AppButton size="sm" disabled={!candidate || busy} onClick={() => setConfirm(true)}>
              {t('settings.line.relay.review')}
            </AppButton>
          </Group>
          <WebDialog
            open={Boolean(confirm && candidate)}
            title={t('settings.line.relay.title')}
            description={fillTemplate(t('settings.line.relay.confirm'), {
              official: officialName, source: selectedSource?.label ?? '', owner, target: selectedTarget?.label ?? '',
            })}
            confirmText={t('settings.line.relay.authorize')}
            cancelText={t('dialog.cancel')}
            danger
            onConfirm={() => { if (candidate && !busy) void update(candidate); }}
            onCancel={() => setConfirm(false)}
          />
        </>
      )}
    </Stack>
  );
}
