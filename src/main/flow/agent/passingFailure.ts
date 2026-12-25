import { classifyFlowError } from '../../../shared/flowErrorReason';

const SERVER_DOWN = /\b50[234]\b/;

export function isPassingFailure(message: string): boolean {
  const reason = classifyFlowError('browser', message);
  return reason === 'timeout' || reason === 'network' || (reason === 'http' && SERVER_DOWN.test(message));
}
