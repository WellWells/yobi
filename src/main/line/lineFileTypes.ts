import { LineError } from './errors';

const FILE_TYPES_SETTING = 'function.file.extension.whitelist';

export function fileExtOf(name: string): string {
  const m = /\.([^.]+)$/.exec(name);
  return m ? m[1].toLowerCase() : '';
}

export function parseAllowedFileTypes(setting: string): Set<string> | null {
  let list: unknown;
  try {
    const parsed = JSON.parse(setting) as { _sck?: { configMap?: Record<string, unknown> } } | null;
    list = parsed?._sck?.configMap?.[FILE_TYPES_SETTING];
  } catch {
    return null;
  }
  if (typeof list !== 'string') return null;
  const allowed = new Set<string>();
  for (const entry of list.split(',')) {
    const ext = entry.trim().toLowerCase();
    if (ext) allowed.add(ext);
  }
  return allowed.size > 0 ? allowed : null;
}

export function refuseFileTypes(names: readonly string[], allowed: ReadonlySet<string>): void {
  const bad = new Set<string>();
  for (const name of names) {
    const ext = fileExtOf(name);
    if (ext && !allowed.has(ext)) bad.add(`.${ext}`);
  }
  if (bad.size === 0) return;
  const list = [...bad].sort().join(', ');
  throw new LineError('INVALID_ARGUMENT', `LINE does not let you send ${list} files, so nothing was sent; put them in a ZIP file and send that, as LINE advises`);
}

export function checkFileTypes(setting: string, names: readonly string[], notify: (note: string) => void, native = false): void {
  const allowed = parseAllowedFileTypes(setting);
  if (!allowed) {
    const who = native ? 'this login has no copy of' : 'LINE PC has not stored';
    notify(`note: ${who} LINE's list of the file types it lets you send, so Yobi cannot check them; LINE may refuse some files`);
    return;
  }
  refuseFileTypes(names, allowed);
}
