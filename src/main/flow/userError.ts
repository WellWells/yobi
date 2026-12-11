import type { SkillInstance } from '../../shared/types';
import { localizeUserFacingError, t } from '../i18n';
import { PRIVATE_ADDRESS_REFUSAL } from '../net/publicWebScope';

type Strings = Record<string, string>;

export class FlowUserError extends Error {
  constructor(readonly key: string, readonly vars: Record<string, string>, english: string) {
    super(english);
    this.name = 'FlowUserError';
  }
}

const PARTLY_DELIVERED = Symbol('partlyDelivered');

export function markPartlyDelivered<T extends Error>(err: T): T {
  Object.defineProperty(err, PARTLY_DELIVERED, { value: true });
  return err;
}

export function isPartlyDelivered(err: unknown): boolean {
  return err instanceof Error && (err as Error & { [PARTLY_DELIVERED]?: boolean })[PARTLY_DELIVERED] === true;
}

export function localizeStepError(err: unknown, strings: Strings): string {
  if (err instanceof FlowUserError) return t(strings, err.key, err.vars);
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes(PRIVATE_ADDRESS_REFUSAL)) return t(strings, 'flow.error.privateAddress');
  return localizeUserFacingError(message, strings);
}

export function stepDisplayName(step: Pick<SkillInstance, 'label' | 'type'>, strings: Strings): string {
  return (step.label ?? '').trim() || t(strings, `flow.skill.${step.type}`);
}

export function describeStepError(
  err: unknown,
  step: Pick<SkillInstance, 'label' | 'type'>,
  strings: Strings,
): string {
  return t(strings, 'flow.error.stepFailed', {
    step: stepDisplayName(step, strings),
    error: localizeStepError(err, strings),
  });
}
