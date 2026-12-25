export interface CopyKeyApi {
  keyState: (virtualKey: number) => number;
  sendInput: (count: number, inputs: Buffer, size: number) => number;
}

export const INPUT_BYTES = 40;
const INPUT_KEYBOARD = 1;
const KEYEVENTF_KEYUP = 0x0002;
const VK_CONTROL = 0x11;
const VK_C = 0x43;
const SCAN_CONTROL = 0x1d;
const SCAN_C = 0x2e;
const MODIFIERS = [0x10, VK_CONTROL, 0x12, 0x5b, 0x5c];

const RELEASE_POLL_MS = 10;
const RELEASE_WAIT_MS = 600;

interface KeyStroke { key: number; scan: number; up: boolean }

const COPY_KEYS: readonly KeyStroke[] = [
  { key: VK_CONTROL, scan: SCAN_CONTROL, up: false },
  { key: VK_C, scan: SCAN_C, up: false },
  { key: VK_C, scan: SCAN_C, up: true },
  { key: VK_CONTROL, scan: SCAN_CONTROL, up: true },
];
const COPIED_AT = 2;

function keyInputs(strokes: readonly KeyStroke[]): Buffer {
  const inputs = Buffer.alloc(strokes.length * INPUT_BYTES);
  strokes.forEach(({ key, scan, up }, index) => {
    const at = index * INPUT_BYTES;
    inputs.writeUInt32LE(INPUT_KEYBOARD, at);
    inputs.writeUInt16LE(key, at + 8);
    inputs.writeUInt16LE(scan, at + 10);
    inputs.writeUInt32LE(up ? KEYEVENTF_KEYUP : 0, at + 12);
  });
  return inputs;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stillHeld(taken: number): KeyStroke[] {
  const gone = COPY_KEYS.slice(0, taken);
  return COPY_KEYS.slice(taken).filter(({ key, up }) => up && gone.some((stroke) => stroke.key === key));
}

export async function sendCopyKeys(api: CopyKeyApi, wait: (ms: number) => Promise<void> = delay): Promise<boolean> {
  for (let waited = 0; MODIFIERS.some((key) => api.keyState(key) < 0); waited += RELEASE_POLL_MS) {
    if (waited >= RELEASE_WAIT_MS) return false;
    await wait(RELEASE_POLL_MS);
  }
  const taken = api.sendInput(COPY_KEYS.length, keyInputs(COPY_KEYS), INPUT_BYTES);
  const held = stillHeld(taken);
  if (held.length > 0) api.sendInput(held.length, keyInputs(held), INPUT_BYTES);
  return taken >= COPIED_AT;
}

let loaded: Promise<CopyKeyApi | null> | null = null;

function loadUser32(): Promise<CopyKeyApi | null> {
  loaded ??= (async () => {
    try {
      const koffi = (await import('koffi')).default;
      const user32 = koffi.load('user32.dll');
      return {
        keyState: user32.func('int16_t __stdcall GetAsyncKeyState(int)'),
        sendInput: user32.func('uint32_t __stdcall SendInput(uint32_t, void *, int)'),
      } as CopyKeyApi;
    } catch {
      return null;
    }
  })();
  return loaded;
}

export async function pressCopyKeys(): Promise<boolean> {
  try {
    const api = await loadUser32();
    return api ? await sendCopyKeys(api) : false;
  } catch {
    return false;
  }
}
