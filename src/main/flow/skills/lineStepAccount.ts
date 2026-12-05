import { isLineError, lineUnavailableError } from '../../line/errors';
import { lineUnavailableHere } from '../../line/linePlatform';
import { FlowUserError } from '../userError';

export function writtenLineAccount(config: Record<string, string>): string {
  if ((config.__accountTemplate ?? config.account ?? '').includes('{{')) {
    throw new FlowUserError('flow.error.lineAccountVariable', {}, 'the LINE account must be picked in the step, not filled in by a variable — pick it in the step');
  }
  return config.account ?? '';
}

export async function noLinePc(detail: string): Promise<Error> {
  if (await lineUnavailableHere()) return lineUnavailableError();
  return new FlowUserError('flow.error.linePcMissing', {}, `this step uses LINE for PC, which is not on this computer (${detail}) — pick the LINE account this step uses`);
}

export async function linePcMissing(err: unknown): Promise<unknown> {
  if (!isLineError(err) || (err.code !== 'DB_NOT_FOUND' && err.code !== 'UNSUPPORTED_PLATFORM')) return err;
  return noLinePc(err.message);
}
