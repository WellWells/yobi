export const PERPLEXITY_AUTO_MODEL_ID = 'auto';

export interface PerplexityModelInfo {
  id: string;
  label: string;
}

export interface PerplexityModelCatalog {
  models: PerplexityModelInfo[];
  updatedAt: string;
}

export interface PerplexityModelChoice {
  modelId: string;
}

export interface PerplexityModelState {
  catalog: PerplexityModelCatalog | null;
  choice: PerplexityModelChoice;
}

export const EMPTY_PERPLEXITY_CHOICE: PerplexityModelChoice = { modelId: '' };

export interface PerplexityPickerSnapshot {
  models: (PerplexityModelInfo & { selected: boolean })[];
}

export interface PerplexityPickerTarget {
  modelId: string | null;
}

export interface PerplexityTargetDecision {
  target: PerplexityPickerTarget;
  choice: PerplexityModelChoice;
  unavailable: string | null;
}

export function resolvePerplexityTarget(
  choice: PerplexityModelChoice,
  snapshot: PerplexityPickerSnapshot,
): PerplexityTargetDecision {
  if (snapshot.models.length === 0) {
    return { target: { modelId: null }, choice, unavailable: null };
  }
  const selectedId = snapshot.models.find((model) => model.selected)?.id ?? '';
  if (!choice.modelId) {
    return { target: { modelId: null }, choice: { modelId: selectedId }, unavailable: null };
  }
  if (!snapshot.models.some((model) => model.id === choice.modelId)) {
    return { target: { modelId: null }, choice: { modelId: selectedId }, unavailable: choice.modelId };
  }
  return {
    target: { modelId: choice.modelId === selectedId ? null : choice.modelId },
    choice,
    unavailable: null,
  };
}

export function perplexitySnapshotToCatalog(snapshot: PerplexityPickerSnapshot, updatedAt: string): PerplexityModelCatalog {
  return { models: snapshot.models.map(({ id, label }) => ({ id, label })), updatedAt };
}

export function samePerplexityCatalogContent(a: PerplexityModelCatalog | null, b: PerplexityModelCatalog | null): boolean {
  if (!a || !b) return a === b;
  const rows = (catalog: PerplexityModelCatalog) => JSON.stringify(catalog.models.map((m) => [m.id, m.label]));
  return rows(a) === rows(b);
}

export function samePerplexityChoice(a: PerplexityModelChoice, b: PerplexityModelChoice): boolean {
  return a.modelId === b.modelId;
}

export function selectedPerplexityModel(state: PerplexityModelState | null): PerplexityModelInfo | null {
  if (!state?.catalog) return null;
  return state.catalog.models.find((model) => model.id === state.choice.modelId) ?? null;
}
