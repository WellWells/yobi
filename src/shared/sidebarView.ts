export const CONVERSATION_SORTS = ['activity', 'created', 'title'] as const;
export type ConversationSort = typeof CONVERSATION_SORTS[number];

export interface SidebarViewPrefs {
  sort: ConversationSort;
  groupByDate: boolean;
}

export const DEFAULT_SIDEBAR_VIEW: SidebarViewPrefs = {
  sort: 'activity',
  groupByDate: true,
};

export function isConversationSort(value: unknown): value is ConversationSort {
  return typeof value === 'string' && (CONVERSATION_SORTS as readonly string[]).includes(value);
}

export function normalizeSidebarView(value: unknown): SidebarViewPrefs {
  const obj = value && typeof value === 'object' ? value as Partial<Record<keyof SidebarViewPrefs, unknown>> : {};
  return {
    sort: isConversationSort(obj.sort) ? obj.sort : DEFAULT_SIDEBAR_VIEW.sort,
    groupByDate: obj.groupByDate !== false,
  };
}

export function mergeSidebarView(current: SidebarViewPrefs, patch: unknown): SidebarViewPrefs {
  const obj = patch && typeof patch === 'object' ? patch as Partial<Record<keyof SidebarViewPrefs, unknown>> : {};
  return {
    sort: isConversationSort(obj.sort) ? obj.sort : current.sort,
    groupByDate: typeof obj.groupByDate === 'boolean' ? obj.groupByDate : current.groupByDate,
  };
}
