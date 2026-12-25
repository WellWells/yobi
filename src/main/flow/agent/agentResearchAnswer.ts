import type { CallContext } from './agentCall';
import type { CallResult } from './agentRunTypes';

export interface ResearchAnswerContext {
  batched: boolean;
  readOnly: boolean;
  prefsReshape: boolean;
  firstCall: boolean;
  changesSomething: boolean;
  planItems: number;
  skillLoaded?: boolean;
  pageUnread?: boolean;
}

export function answersAsResearched(result: CallResult, ctx: ResearchAnswerContext): boolean {
  if (result.label !== 'research' || result.status !== 'ok') return false;
  if (result.partial === true || result.foreign === true || result.unsourced === true) return false;
  if (!result.answer?.trim()) return false;
  return mayAnswerAsResearched(result.config, ctx);
}

export function namesPage({ url, urls, arguments: args }: Record<string, string>): boolean {
  return !!url || !!urls || /https?:/.test(args ?? '');
}

export function mayAnswerAsResearched(config: Record<string, string>, ctx: ResearchAnswerContext): boolean {
  if (ctx.prefsReshape || ctx.skillLoaded || ctx.pageUnread) return false;
  return !researchIsPart(config, ctx);
}

export function researchIsPart(config: Record<string, string>, ctx: ResearchAnswerContext): boolean {
  if (ctx.batched || ctx.readOnly || ctx.changesSomething) return true;
  const said = config.answer;
  if (said === 'true') return false;
  if (said === 'false') return true;
  return !ctx.firstCall || ctx.planItems > 1;
}

export function researchCallContext(
  ctx: CallContext,
  tool: string,
  config: Record<string, string>,
  answer: ResearchAnswerContext,
): CallContext {
  if (tool !== 'research' || !ctx.asker || !researchIsPart(config, answer)) return ctx;
  return { ...ctx, asker: { ...ctx.asker, part: true } };
}
