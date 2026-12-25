import {
  buildByokGroupUrl, buildByokUrl, byokGroupIdFromUrl, byokIdFromUrl, isGeminiApiBaseUrl, isModelUrlHidden,
} from '../../../../../shared/types';
import type { ByokSettingsSnapshot, HiddenSources } from '../../../../../shared/types';

export interface FallbackChoice {
  value: string;
  label: string;
}

export function holdsGeminiKey({ instances, groups }: ByokSettingsSnapshot, url: string): boolean {
  const keyId = byokIdFromUrl(url);
  const ids = keyId ? [keyId] : groups.find((group) => group.id === byokGroupIdFromUrl(url))?.memberIds ?? [];
  return instances.some((instance) => ids.includes(instance.id) && instance.hasKey && isGeminiApiBaseUrl(instance.baseUrl));
}

export function geminiFallbackChoices(
  snapshot: ByokSettingsSnapshot,
  hidden: HiddenSources,
  selected: string,
): { groups: FallbackChoice[]; keys: FallbackChoice[] } {
  const shown = (entries: ReadonlyArray<{ id: string; name: string }>, urlOf: (id: string) => string): FallbackChoice[] => entries
    .map(({ id, name }) => ({ value: urlOf(id), label: name }))
    .filter(({ value }) => value === selected || (holdsGeminiKey(snapshot, value) && !isModelUrlHidden(value, hidden)));
  return { groups: shown(snapshot.groups, buildByokGroupUrl), keys: shown(snapshot.instances, buildByokUrl) };
}
