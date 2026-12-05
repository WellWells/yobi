export interface GeminiModelInfo {
  id: string;
  label: string;
  sublabel: string;
}

export interface GeminiThinkingInfo {
  label: string;
  sublabel: string;
}

export interface GeminiModelCatalog {
  models: GeminiModelInfo[];
  thinking: GeminiThinkingInfo | null;
  updatedAt: string;
  rev?: number;
}

export const GEMINI_CATALOG_REV = 2;

export interface GeminiModelChoice {
  modelId: string;
  extendedThinking: boolean | null;
}

export interface GeminiModelState {
  catalog: GeminiModelCatalog | null;
  choice: GeminiModelChoice;
}

export const EMPTY_GEMINI_CHOICE: GeminiModelChoice = { modelId: '', extendedThinking: null };

export interface GeminiPickerSnapshot {
  models: (GeminiModelInfo & { selected: boolean })[];
  thinking: (GeminiThinkingInfo & { selected: boolean }) | null;
  signedIn: boolean | null;
}

export interface GeminiPickerTarget {
  modelId: string | null;
  thinking: boolean | null;
}

export interface GeminiTargetDecision {
  target: GeminiPickerTarget;
  choice: GeminiModelChoice;
  unavailable: string | null;
}

export function resolveGeminiTarget(choice: GeminiModelChoice, snapshot: GeminiPickerSnapshot): GeminiTargetDecision {
  const selectedId = snapshot.models.find((model) => model.selected)?.id ?? null;
  let modelId = choice.modelId;
  let unavailable: string | null = null;

  if (snapshot.models.length === 0) {
    modelId = choice.modelId;
  } else if (!modelId) {
    modelId = selectedId ?? '';
  } else if (!snapshot.models.some((model) => model.id === modelId)) {
    unavailable = modelId;
    modelId = selectedId ?? '';
  }

  const extendedThinking = snapshot.thinking && choice.extendedThinking === null
    ? snapshot.thinking.selected
    : choice.extendedThinking;

  return {
    target: {
      modelId: snapshot.models.length > 0 && modelId && modelId !== selectedId ? modelId : null,
      thinking: snapshot.thinking && extendedThinking !== null && extendedThinking !== snapshot.thinking.selected
        ? extendedThinking
        : null,
    },
    choice: { modelId, extendedThinking },
    unavailable,
  };
}

export function snapshotToCatalog(snapshot: GeminiPickerSnapshot, updatedAt: string): GeminiModelCatalog {
  return {
    models: snapshot.models.map(({ id, label, sublabel }) => ({ id, label, sublabel })),
    thinking: snapshot.thinking ? { label: snapshot.thinking.label, sublabel: snapshot.thinking.sublabel } : null,
    updatedAt,
    rev: GEMINI_CATALOG_REV,
  };
}

export function sameCatalogContent(a: GeminiModelCatalog | null, b: GeminiModelCatalog | null): boolean {
  if (!a || !b) return a === b;
  const models = (catalog: GeminiModelCatalog) => catalog.models.map((m) => `${m.id}\u0000${m.label}\u0000${m.sublabel}`).join('\u0001');
  const thinking = (catalog: GeminiModelCatalog) => (catalog.thinking ? `${catalog.thinking.label}\u0000${catalog.thinking.sublabel}` : '');
  return a.rev === b.rev && models(a) === models(b) && thinking(a) === thinking(b);
}

export function sameGeminiChoice(a: GeminiModelChoice, b: GeminiModelChoice): boolean {
  return a.modelId === b.modelId && a.extendedThinking === b.extendedThinking;
}

export function geminiModelShortLabel(label: string): string {
  const short = label.replace(/^\d+(?:\.\d+)*\s+/, '').trim();
  return short || label;
}

export function selectedGeminiModel(state: GeminiModelState | null): GeminiModelInfo | null {
  if (!state?.catalog) return null;
  return state.catalog.models.find((model) => model.id === state.choice.modelId) ?? null;
}
