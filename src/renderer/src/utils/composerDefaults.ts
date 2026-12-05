const AGENT_DEFAULT_KEY = 'yobi.composer.agentDefault';

export function loadAgentDefault(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): boolean {
  try {
    return storage?.getItem(AGENT_DEFAULT_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAgentDefault(on: boolean, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(AGENT_DEFAULT_KEY, on ? '1' : '0');
  } catch {
  }
}
