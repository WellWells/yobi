export interface ChatgptOptionInfo {
  id: string;
  label: string;
  sublabel: string;
}

export interface ChatgptModelInfo extends ChatgptOptionInfo {
  efforts: ChatgptOptionInfo[];
}

export interface ChatgptThinkingInfo {
  label: string;
  sublabel: string;
}

export interface ChatgptModelCatalog {
  models: ChatgptModelInfo[];
  thinking: ChatgptThinkingInfo | null;
  updatedAt: string;
}

export interface ChatgptModelChoice {
  modelId: string;
  effort: string;
  thinking: boolean | null;
}

export interface ChatgptModelState {
  catalog: ChatgptModelCatalog | null;
  choice: ChatgptModelChoice;
}

export const EMPTY_CHATGPT_CHOICE: ChatgptModelChoice = { modelId: '', effort: '', thinking: null };

type Selectable<T> = T & { selected: boolean };

export type ChatgptSnapshotModel = Selectable<ChatgptOptionInfo> & { efforts: Selectable<ChatgptOptionInfo>[] };

export interface ChatgptPickerSnapshot {
  models: ChatgptSnapshotModel[];
  thinking: Selectable<ChatgptThinkingInfo> | null;
}

export interface ChatgptPickerTarget {
  modelId: string | null;
  effort: string | null;
  thinking: boolean | null;
}

export interface ChatgptTargetDecision {
  target: ChatgptPickerTarget;
  modelId: string;
  unavailable: string | null;
}

export function resolveChatgptTarget(choice: ChatgptModelChoice, snapshot: ChatgptPickerSnapshot): ChatgptTargetDecision {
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

  const model = snapshot.models.find((entry) => entry.id === modelId);
  const offersEffort = !!choice.effort && !!model?.efforts.some((effort) => effort.id === choice.effort);
  return {
    target: {
      modelId: model && modelId !== selectedId ? modelId : null,
      effort: offersEffort ? choice.effort : null,
      thinking: snapshot.thinking ? choice.thinking : null,
    },
    modelId,
    unavailable,
  };
}

export function reconcileChatgptChoice(modelId: string, wanted: ChatgptModelChoice, snapshot: ChatgptPickerSnapshot): ChatgptModelChoice {
  const model = snapshot.models.find((entry) => entry.id === modelId);
  const live = model?.efforts.find((effort) => effort.selected)?.id ?? '';
  const effort = model && wanted.effort && model.efforts.some((step) => step.id === wanted.effort)
    ? wanted.effort
    : live;
  const thinking = snapshot.thinking
    ? (wanted.thinking === null ? snapshot.thinking.selected : wanted.thinking)
    : null;
  return { modelId: model ? modelId : '', effort, thinking };
}

function stripSelection<T extends { selected: boolean }>(entry: T): Omit<T, 'selected'> {
  const { selected: _selected, ...rest } = entry;
  return rest;
}

export function chatgptCatalogFromSnapshot(
  previous: ChatgptModelCatalog | null,
  snapshot: ChatgptPickerSnapshot,
  updatedAt: string,
): ChatgptModelCatalog | null {
  if (snapshot.models.length === 0 && !snapshot.thinking) return previous;
  return {
    models: snapshot.models.map((model) => ({
      id: model.id,
      label: model.label,
      sublabel: model.sublabel,
      efforts: model.efforts.map(stripSelection),
    })),
    thinking: snapshot.thinking ? stripSelection(snapshot.thinking) : null,
    updatedAt,
  };
}

export function trustedChatgptCatalog(catalog: ChatgptModelCatalog | null): ChatgptModelCatalog | null {
  if (!catalog || catalog.thinking || catalog.models.length !== 1) return catalog;
  return catalog.models[0].efforts.length > 1 ? catalog : null;
}

export function sameChatgptCatalogContent(a: ChatgptModelCatalog | null, b: ChatgptModelCatalog | null): boolean {
  if (!a || !b) return a === b;
  return JSON.stringify([a.models, a.thinking]) === JSON.stringify([b.models, b.thinking]);
}

export function sameChatgptChoice(a: ChatgptModelChoice, b: ChatgptModelChoice): boolean {
  return a.modelId === b.modelId && a.effort === b.effort && a.thinking === b.thinking;
}

export function selectedChatgptModel(state: ChatgptModelState | null): ChatgptModelInfo | null {
  if (!state?.catalog) return null;
  return state.catalog.models.find((model) => model.id === state.choice.modelId) ?? null;
}

export function selectedChatgptEffort(state: ChatgptModelState | null): ChatgptOptionInfo | null {
  const model = selectedChatgptModel(state);
  if (!model || !state) return null;
  return model.efforts.find((effort) => effort.id === state.choice.effort) ?? null;
}
