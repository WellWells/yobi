import type { ConnectorRef } from '../../../shared/builtinConnectors';
import type { McpRegistry } from '../../mcp';
import { FlowAbortError } from '../runtime';

export const SWEEP_CONNECT_WAIT_MS = 10_000;

export interface ConnectForRunRequest {
  declared?: readonly string[];
  allowed?: readonly string[];
  signal?: AbortSignal;
  onConnecting?: (servers: readonly ConnectorRef[]) => void;
}

export async function connectServersForRun(
  registry: Pick<McpRegistry, 'connectForUse'>,
  request: ConnectForRunRequest,
): Promise<void> {
  const { declared, allowed, signal } = request;
  const ids = declared ? declared.filter((id) => !allowed || allowed.includes(id)) : allowed;
  if (ids?.length === 0) return;
  const use = registry.connectForUse?.(ids, declared !== undefined);
  if (!use || use.servers.length === 0) return;
  request.onConnecting?.(use.servers);
  await settleWithin(use.settled, signal, declared ? undefined : SWEEP_CONNECT_WAIT_MS);
}

function settleWithin(task: Promise<void>, signal: AbortSignal | undefined, waitMs: number | undefined): Promise<void> {
  if (signal?.aborted) return Promise.reject(new FlowAbortError());
  return new Promise<void>((resolve, reject) => {
    const timer = waitMs === undefined ? undefined : setTimeout(finish, waitMs);
    function finish(): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }
    function onAbort(): void {
      clearTimeout(timer);
      reject(new FlowAbortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    void task.then(finish, finish);
  });
}
