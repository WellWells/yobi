import { useMemo } from 'react';
import type { FlowDefinition } from '../../../../shared/types';
import { useI18nStore } from '../../store/i18nStore';
import { indexFlow, type FlowSearchIndex } from './flowSearch';
import { summaryContext } from './outline/rowText';
import { useNamedModels } from './useNamedModels';

const NONE: ReadonlyMap<string, FlowSearchIndex> = new Map();

export function useFlowSearchIndex(flows: readonly FlowDefinition[], enabled: boolean): ReadonlyMap<string, FlowSearchIndex> {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const models = useNamedModels();
  return useMemo(
    () => (enabled ? new Map(flows.map((flow) => [flow.id, indexFlow(flow, summaryContext(flow, t, models, locale))])) : NONE),
    [enabled, flows, t, models, locale],
  );
}
