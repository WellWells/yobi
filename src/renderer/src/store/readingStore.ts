import { create } from 'zustand';
import {
  DEFAULT_READING_PREFS,
  mergeReadingPrefs,
  normalizeReadingPrefs,
  type ReadingFont,
  type ReadingPrefs,
} from '../../../shared/readingPrefs';

export type { ReadingFont, ReadingPrefs };

export const READING_STORAGE_KEY = 'yobi-reading';

interface ReadingState {
  prefs: ReadingPrefs;
  previewFont: ReadingFont | null;
  setReadingPrefs: (patch: Partial<ReadingPrefs>) => void;
}

export function parseStoredReadingPrefs(raw: string | null): ReadingPrefs {
  if (!raw) return DEFAULT_READING_PREFS;
  try {
    return normalizeReadingPrefs(JSON.parse(raw));
  } catch {
    return DEFAULT_READING_PREFS;
  }
}

function readStored(): ReadingPrefs {
  try {
    return parseStoredReadingPrefs(localStorage.getItem(READING_STORAGE_KEY));
  } catch {
    return DEFAULT_READING_PREFS;
  }
}

function writeStored(prefs: ReadingPrefs): void {
  try {
    localStorage.setItem(READING_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
  }
}

export function applyReadingAttributes(prefs: ReadingPrefs, previewFont: ReadingFont | null = null): void {
  const root = document.documentElement;
  const font = previewFont ?? prefs.font;
  if (font === 'default') root.removeAttribute('data-reading-font');
  else root.setAttribute('data-reading-font', font);
}

const initial = readStored();
applyReadingAttributes(initial);

let updateSeq = 0;

export const useReadingStore = create<ReadingState>((set, get) => ({
  prefs: initial,
  previewFont: null,

  setReadingPrefs: (patch) => {
    const next = mergeReadingPrefs(get().prefs, patch);
    writeStored(next);
    applyReadingAttributes(next, get().previewFont);
    set({ prefs: next });
    const seq = ++updateSeq;
    window.electronAPI.updateReadingPrefs(patch).then((saved) => {
      if (seq === updateSeq) adoptReadingPrefs(saved);
    }).catch(() => {});
  },
}));

function adoptReadingPrefs(raw: unknown): void {
  const prefs = normalizeReadingPrefs(raw);
  writeStored(prefs);
  const { prefs: current, previewFont } = useReadingStore.getState();
  if (prefs.font === current.font && prefs.fullWidth === current.fullWidth) return;
  applyReadingAttributes(prefs, previewFont);
  useReadingStore.setState({ prefs });
}

export function previewReadingFont(font: ReadingFont | null): void {
  const { prefs, previewFont } = useReadingStore.getState();
  if (previewFont === font) return;
  applyReadingAttributes(prefs, font);
  useReadingStore.setState({ previewFont: font });
}

export function initReadingFromConfig(): void {
  const seq = updateSeq;
  window.electronAPI.getReadingPrefs().then((raw) => {
    if (seq === updateSeq) adoptReadingPrefs(raw);
  }).catch(() => {});
}

export function readingMaxWidth(fullWidth: boolean, normal: number): number | undefined {
  return fullWidth ? undefined : normal;
}
