import { LineError } from './errors';
import { goQuote } from './lineGoText';
import { goField, isObject, parseJson } from './lineMessageParts';

export interface ChatFolder {
  name: string;
  chats: string[];
}

export const FOLDERS_SQL = "SELECT _value FROM _setting WHERE _key='#chat.folder'";

const FIRST_OWN_FOLDER = 100;

export function parseFolders(raw: string): ChatFolder[] {
  const setting = parseJson(raw);
  const value = isObject(setting) ? goField(setting, 'Value') : undefined;
  const slots = typeof value === 'string' ? parseJson(value) : undefined;
  if (!isObject(slots)) return [];
  const out: ChatFolder[] = [];
  for (const key of Object.keys(slots).sort()) {
    const slot = slots[key];
    const folder = typeof slot === 'string' ? parseJson(slot) : undefined;
    if (!isObject(folder)) continue;
    const id = goField(folder, 'ID');
    const name = goField(folder, 'Name');
    const chats = goField(folder, 'chatIdArr') ?? [];
    if (typeof id !== 'number' || id < FIRST_OWN_FOLDER || typeof name !== 'string' || !name) continue;
    if (!Array.isArray(chats) || !chats.every((chat) => typeof chat === 'string')) continue;
    out.push({ name, chats });
  }
  return out;
}

export function pickFolder(folders: readonly ChatFolder[], name: string): ChatFolder {
  const low = name.toLowerCase();
  const found = folders.find((f) => f.name === name) ?? folders.find((f) => f.name.toLowerCase() === low);
  if (found) return found;
  const none = `no chat folder is named ${goQuote(name)}`;
  throw new LineError('INVALID_ARGUMENT', folders.length === 0
    ? `${none}: there are none here (folders are read from LINE for PC, which keeps them on this computer)`
    : `${none} (folders: ${folders.map((f) => goQuote(f.name)).join(', ')})`);
}
