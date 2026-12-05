import { builtinById, isBuiltinFlowId, linkCommandFor } from './linkSites/registry';
import { PAGE_ANALYZE_FLOW_ID } from './pageAnalyzeLine';
import { parseVideoInput } from './ytdl';

export type BuiltinFlowRight = 'analyze' | 'download';

export function builtinFlowRight(flowId: string, input: string): BuiltinFlowRight | null {
  if (flowId === PAGE_ANALYZE_FLOW_ID) return 'analyze';
  if (!isBuiltinFlowId(flowId)) return null;
  const action = builtinById(linkCommandFor(input)?.flowId ?? flowId)?.action;
  if (action === 'analyze') return 'analyze';
  return action === 'menu' && parseVideoInput(input)?.quality === 'summary' ? 'analyze' : 'download';
}
