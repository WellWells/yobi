import { ClipboardItem, clipboard, systemPreferences } from 'electron';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export function checkMacosAccessibility(): boolean {
  if (process.platform !== 'darwin') return true;
  return systemPreferences.isTrustedAccessibilityClient(false);
}

export function promptMacosAccessibility(): void {
  if (process.platform !== 'darwin') return;
  systemPreferences.isTrustedAccessibilityClient(true);
}

const RESTORABLE_TYPES: readonly string[] = [
  'text/plain',
  'text/html',
  'text/rtf',
  'image/png',
  'text/uri-list',
];

const POLL_INTERVAL_MS = 20;
const POLL_MAX_ATTEMPTS = 150;

interface ClipboardEntry {
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}

interface ClipboardSnapshot {
  items: ClipboardEntry[][];
}

export async function readClipboardItems(): Promise<Electron.ClipboardItem[]> {
  try {
    return await clipboard.read();
  } catch {
    return [];
  }
}

async function readClipboardText(): Promise<string> {
  try {
    return await clipboard.readText();
  } catch {
    return '';
  }
}

export async function clipboardBytes(
  item: Electron.ClipboardItem,
  type: string,
): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const payload = await item.getType(type);
    if (!(payload instanceof Blob)) return null;
    return new Uint8Array(await payload.arrayBuffer());
  } catch {
    return null;
  }
}

function clipboardBlob(bytes: Uint8Array<ArrayBuffer>, type: string): Blob {
  return new Blob([bytes], { type });
}

export async function backupClipboard(): Promise<ClipboardSnapshot> {
  const items: ClipboardEntry[][] = [];
  for (const item of await readClipboardItems()) {
    const entries: ClipboardEntry[] = [];
    for (const type of item.types) {
      if (!RESTORABLE_TYPES.includes(type)) continue;
      const bytes = await clipboardBytes(item, type);
      if (bytes) entries.push({ type, bytes });
    }
    if (entries.length > 0) items.push(entries);
  }
  return { items };
}

export async function restoreClipboard(snapshot: ClipboardSnapshot): Promise<void> {
  if (snapshot.items.length === 0) {
    clipboard.clear();
    return;
  }

  const items = snapshot.items.map((entries) => new ClipboardItem(
    Object.fromEntries(entries.map((entry) => [entry.type, clipboardBlob(entry.bytes, entry.type)])),
  ));

  try {
    await clipboard.write(items);
  } catch {
    return;
  }
}

async function pollClipboard(finish: (value: string) => Promise<void>): Promise<void> {
  for (let attempt = 0; attempt <= POLL_MAX_ATTEMPTS; attempt++) {
    const text = (await readClipboardText()).trim();
    if (text) {
      await finish(text);
      return;
    }
    await delay(POLL_INTERVAL_MS);
  }
  await finish('');
}

export async function restoreClipboardAfterTask(
  snapshot: ClipboardSnapshot,
  providerAnswer: string,
): Promise<boolean> {
  const answer = providerAnswer.trim();
  if (!answer) return false;
  const current = (await readClipboardText()).trim();
  if (!current || current !== answer) return false;
  await restoreClipboard(snapshot);
  return true;
}

export async function clipboardFingerprint(): Promise<string> {
  const hash = createHash('sha256');
  for (const entries of (await backupClipboard()).items) {
    for (const { type, bytes } of entries) hash.update(`${type}\0`).update(bytes).update('\0');
    hash.update('\n');
  }
  return hash.digest('hex');
}

export async function handAnswerToClipboard(
  fingerprintAtPress: string,
  answer: string,
  providerAnswer: string,
): Promise<boolean> {
  const text = answer.trim();
  if (!text) return false;
  const leaked = providerAnswer.trim();
  const untouched = await clipboardFingerprint() === fingerprintAtPress
    || (leaked !== '' && (await readClipboardText()).trim() === leaked);
  if (!untouched) return false;
  try {
    await clipboard.writeText(text);
  } catch {
    return false;
  }
  return true;
}

let captureInFlight: Promise<string> | null = null;

export function isClipboardCaptureInFlight(): boolean {
  return captureInFlight !== null;
}

export function captureSelectedText(): Promise<string> {
  if (captureInFlight) return Promise.resolve('');
  const run = runCapture();
  captureInFlight = run;
  return run.finally(() => {
    captureInFlight = null;
  });
}

async function runCapture(): Promise<string> {
  const snapshot = await backupClipboard();
  clipboard.clear();

  return new Promise((resolve) => {
    const finish = async (value: string): Promise<void> => {
      await restoreClipboard(snapshot);
      resolve(value);
    };

    switch (process.platform) {
      case 'darwin': {
        const script = [
          'tell application "System Events"',
          '    set frontProc to first application process whose frontmost is true',
          '    try',
          '        set sel to value of attribute "AXSelectedText" of (value of attribute "AXFocusedUIElement" of frontProc)',
          '        if sel is not "" then return sel',
          '    end try',
          '    tell frontProc to keystroke "c" using {command down}',
          '    return ""',
          'end tell',
        ].join('\n');

        execFile('/usr/bin/osascript', ['-e', script], (err, stdout) => {
          if (err) {
            void finish('');
            return;
          }
          const axText = stdout.trim();
          if (axText) {
            void finish(axText);
            return;
          }
          void pollClipboard(finish);
        });
        break;
      }
      case 'linux':
        execFile('xdotool', ['key', 'ctrl+c'], () => void pollClipboard(finish));
        break;
      default:
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command',
            'Add-Type -A System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait("^c")'],
          { windowsHide: true },
          () => void pollClipboard(finish),
        );
    }
  });
}
