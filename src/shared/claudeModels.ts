export interface ClaudeOptionInfo {
  id: string;
  label: string;
  sublabel: string;
}

export interface ClaudeThinkingInfo {
  label: string;
  sublabel: string;
}

export interface ClaudeModelOptions {
  efforts: ClaudeOptionInfo[];
  thinking: ClaudeThinkingInfo | null;
}

export interface ClaudeModelInfo extends ClaudeOptionInfo {
  options: ClaudeModelOptions | null;
  legacy?: boolean;
}

export interface ClaudeOfficialModel {
  id: string;
  name: string;
  legacy: boolean;
}

export interface ClaudeModelCatalog {
  models: ClaudeModelInfo[];
  updatedAt: string;
}

export interface ClaudeModelChoice {
  modelId: string;
  effort: string;
  thinking: boolean | null;
}

export interface ClaudeModelState {
  catalog: ClaudeModelCatalog | null;
  choice: ClaudeModelChoice;
}

export const EMPTY_CLAUDE_CHOICE: ClaudeModelChoice = { modelId: '', effort: '', thinking: null };

type Selectable<T> = T & { selected: boolean };

export interface ClaudePickerSnapshot {
  models: (Selectable<ClaudeOptionInfo> & { more?: boolean })[];
  locked?: string[];
  official?: ClaudeOfficialModel[] | null;
  pageOrdered?: boolean;
  options: {
    efforts: Selectable<ClaudeOptionInfo>[];
    thinking: Selectable<ClaudeThinkingInfo> | null;
  } | null;
}

export interface ClaudePickerTarget {
  modelId: string | null;
  effort: string | null;
  thinking: boolean | null;
}

export interface ClaudeTargetDecision {
  target: ClaudePickerTarget;
  modelId: string;
  unavailable: string | null;
}

export function resolveClaudeTarget(choice: ClaudeModelChoice, snapshot: ClaudePickerSnapshot): ClaudeTargetDecision {
  const selectedId = snapshot.models.find((model) => model.selected)?.id ?? null;
  let modelId = choice.modelId;
  let unavailable: string | null = null;

  if (snapshot.models.length > 0) {
    if (!modelId) {
      modelId = selectedId ?? '';
    } else if (!snapshot.models.some((model) => model.id === modelId)) {
      unavailable = modelId;
      modelId = selectedId ?? snapshot.models[0].id;
    }
  }

  const keepOptions = unavailable === null;
  return {
    target: {
      modelId: snapshot.models.length > 0 && modelId && modelId !== selectedId ? modelId : null,
      effort: keepOptions && choice.effort ? choice.effort : null,
      thinking: keepOptions ? choice.thinking : null,
    },
    modelId,
    unavailable,
  };
}

export function reconcileClaudeChoice(modelId: string, wanted: ClaudeModelChoice, snapshot: ClaudePickerSnapshot): ClaudeModelChoice {
  const options = snapshot.options;
  if (!options) return { modelId, effort: wanted.effort, thinking: wanted.thinking };
  const selectedEffort = options.efforts.find((effort) => effort.selected)?.id ?? '';
  const effort = wanted.effort && options.efforts.some((level) => level.id === wanted.effort)
    ? wanted.effort
    : selectedEffort;
  const thinking = options.thinking
    ? (wanted.thinking === null ? options.thinking.selected : wanted.thinking)
    : null;
  return { modelId, effort, thinking };
}

function stripSelection<T extends { selected: boolean }>(entry: T): Omit<T, 'selected'> {
  const { selected: _selected, ...rest } = entry;
  return rest;
}

export function mergeClaudeCatalog(
  previous: ClaudeModelCatalog | null,
  snapshot: ClaudePickerSnapshot,
  updatedAt: string,
): ClaudeModelCatalog | null {
  if (snapshot.models.length === 0) return catalogFromOfficial(previous, snapshot.official ?? null, updatedAt);
  const official = new Map((snapshot.official ?? []).map((model) => [model.id, model]));
  const before = new Map((previous?.models ?? []).map((model) => [model.id, model]));
  const isLegacy = (model: ClaudePickerSnapshot['models'][number]): boolean | undefined =>
    official.get(model.id)?.legacy
    ?? (snapshot.pageOrdered ? model.more === true : before.get(model.id)?.legacy);
  const known = new Map((previous?.models ?? []).map((model) => [model.id, model.options]));
  const rank = new Map(snapshot.pageOrdered ? [] : (previous?.models ?? []).map((model, index) => [model.id, index]));
  const position = (id: string, pageIndex: number): number => rank.get(id) ?? rank.size + pageIndex;
  const ordered = snapshot.models
    .map((model, pageIndex) => ({ model, at: position(model.id, pageIndex) }))
    .sort((a, b) => a.at - b.at)
    .map(({ model }) => model);
  return {
    models: ordered.map((model) => {
      const options: ClaudeModelOptions | null = model.selected && snapshot.options
        ? {
          efforts: snapshot.options.efforts.map(stripSelection),
          thinking: snapshot.options.thinking ? stripSelection(snapshot.options.thinking) : null,
        }
        : known.get(model.id) ?? null;
      const entry: ClaudeModelInfo = { id: model.id, label: model.label, sublabel: model.sublabel, options };
      const legacy = isLegacy(model);
      if (legacy !== undefined) entry.legacy = legacy;
      return entry;
    }),
    updatedAt,
  };
}

export function claudeOfficialLabel(name: string): string {
  return name.replace(/^Claude\s+/i, '').trim() || name;
}

export function claudeModelFamily(id: string): string {
  return id.split('-').find((part) => part !== 'claude' && /^[a-z]+$/.test(part)) ?? '';
}

export function catalogFromOfficial(
  previous: ClaudeModelCatalog | null,
  official: ClaudeOfficialModel[] | null,
  updatedAt: string,
): ClaudeModelCatalog | null {
  if (!previous || !official || official.length === 0) return previous;
  const kept = new Map(previous.models.map((model) => [model.id, model]));
  const lines = new Set(previous.models.filter((model) => !model.legacy).map((model) => claudeModelFamily(model.id)));
  const listed = official.filter((model) => kept.has(model.id) || (!model.legacy && lines.has(claudeModelFamily(model.id))));
  if (listed.length === 0) return previous;
  const ordered = [...listed.filter((model) => !model.legacy), ...listed.filter((model) => model.legacy)];
  return {
    models: ordered.map((model) => {
      const cached = kept.get(model.id);
      const entry: ClaudeModelInfo = {
        id: model.id,
        label: claudeOfficialLabel(model.name),
        sublabel: cached?.sublabel ?? '',
        options: cached?.options ?? null,
        legacy: model.legacy,
      };
      return entry;
    }),
    updatedAt,
  };
}

export function claudeModelVersion(id: string): number[] {
  const parts = id.split('-');
  const line = parts.findIndex((part) => part !== 'claude' && /^[a-z]+$/.test(part));
  return parts.slice(line + 1).filter((part) => /^\d{1,2}$/.test(part)).map(Number);
}

function newerVersion(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

function wasCurrent(model: ClaudeModelInfo, catalog: ClaudeModelCatalog): boolean {
  if (model.legacy !== undefined) return !model.legacy;
  const line = claudeModelFamily(model.id);
  const version = claudeModelVersion(model.id);
  return !catalog.models.some((other) => claudeModelFamily(other.id) === line && newerVersion(claudeModelVersion(other.id), version));
}

export function upgradeClaudeChoice(
  choice: ClaudeModelChoice,
  previous: ClaudeModelCatalog | null,
  next: ClaudeModelCatalog | null,
): { choice: ClaudeModelChoice; from: string } | null {
  const was = previous?.models.find((model) => model.id === choice.modelId);
  const now = next?.models.find((model) => model.id === choice.modelId);
  if (!previous || !was || !wasCurrent(was, previous) || now?.legacy !== true) return null;
  const line = claudeModelFamily(choice.modelId);
  const current = next?.models.find((model) => model.legacy === false && claudeModelFamily(model.id) === line);
  if (!line || !current) return null;
  return { choice: { modelId: current.id, effort: '', thinking: null }, from: choice.modelId };
}

export function claudeModelsMissedByMenu(snapshot: ClaudePickerSnapshot): string[] {
  if (!snapshot.official || snapshot.models.length === 0) return [];
  const seen = new Set([...snapshot.models.map((model) => model.id), ...(snapshot.locked ?? [])]);
  return snapshot.official.filter((model) => !model.legacy && !seen.has(model.id)).map((model) => model.id);
}

export function sameClaudeCatalogContent(a: ClaudeModelCatalog | null, b: ClaudeModelCatalog | null): boolean {
  if (!a || !b) return a === b;
  return JSON.stringify(a.models) === JSON.stringify(b.models);
}

export function sameClaudeChoice(a: ClaudeModelChoice, b: ClaudeModelChoice): boolean {
  return a.modelId === b.modelId && a.effort === b.effort && a.thinking === b.thinking;
}

export function selectedClaudeModel(state: ClaudeModelState | null): ClaudeModelInfo | null {
  if (!state?.catalog) return null;
  return state.catalog.models.find((model) => model.id === state.choice.modelId) ?? null;
}

export function claudeOptionsUnknown(state: ClaudeModelState | null): boolean {
  const model = selectedClaudeModel(state);
  return model !== null && model.options === null;
}

export function selectedClaudeEffort(state: ClaudeModelState | null): ClaudeOptionInfo | null {
  const model = selectedClaudeModel(state);
  if (!model?.options || !state) return null;
  return model.options.efforts.find((effort) => effort.id === state.choice.effort) ?? null;
}
