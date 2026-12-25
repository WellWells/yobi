const AGENT_DEFAULT_KEY = 'yobi.composer.agentDefault';

export function loadAgentDefault(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    return (storage ?? globalThis.localStorage)?.getItem(AGENT_DEFAULT_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAgentDefault(on: boolean, storage?: Pick<Storage, 'setItem'>): void {
  try {
    (storage ?? globalThis.localStorage)?.setItem(AGENT_DEFAULT_KEY, on ? '1' : '0');
  } catch {
  }
}
