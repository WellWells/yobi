const PAGE = [...crypto.getRandomValues(new Uint8Array(4))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

let sends = 0;

export function newSendId(kind: 'send' | 'cmd'): string {
  sends += 1;
  return `${kind}-${Date.now()}-${PAGE}-${sends}`;
}
