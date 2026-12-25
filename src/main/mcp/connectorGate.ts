import { AsyncLocalStorage } from 'node:async_hooks';

const gate = new AsyncLocalStorage<(serverId: string) => boolean>();

export function withConnectorGate<T>(withdrawn: (serverId: string) => boolean, fn: () => T): T {
  return gate.run(withdrawn, fn);
}

export function isConnectorWithdrawn(serverId: string): boolean {
  return gate.getStore()?.(serverId) === true;
}

export const CONNECTOR_WITHDRAWN =
  'The owner has just taken this connector away from the person asking, so this call was not made. Do not call this connector again. Finish with what you already have, and say plainly what could not be done.';
