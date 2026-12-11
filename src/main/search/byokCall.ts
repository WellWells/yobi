import { runByokCompletion } from '../providers/byokClient';
import { yieldRunSlot } from '../flow/flowQueue';
import { stopSignal, throwIfStopped } from '../flow/stopSignal';

export async function runByokSearchCompletion(
  prompt: string,
  targetUrl: string,
  timeoutMs: number,
  deadline?: AbortSignal,
): Promise<string> {
  throwIfStopped();
  const stop = stopSignal();
  const signal = stop && deadline ? AbortSignal.any([stop, deadline]) : stop ?? deadline;
  const { response } = await yieldRunSlot(() => runByokCompletion(targetUrl, prompt, timeoutMs, signal));
  return response;
}
