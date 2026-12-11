import type { MemoryCurateProposal } from './memoryCurate';
import { cleanMemoryText, memoryDedupeKey } from './userMemory';

export const MEMORY_IMPORT_FILE_MAX_BYTES = 1_000_000;

export const MEMORY_IMPORT_MAX_ITEMS = 200;

export const MEMORY_IMPORT_EXTENSIONS = ['md', 'txt', 'json'] as const;

export type MemoryImportFailure = 'cancelled' | 'empty' | 'tooLarge' | 'failed';

export type MemoryImportResult =
  | {
    ok: true;
    proposal: MemoryCurateProposal;
    duplicates: number;
  }
  | { ok: false; reason: MemoryImportFailure; error?: string };

export type MemoryExportFileResult =
  | { status: 'saved'; filePath: string }
  | { status: 'cancelled' | 'empty' }
  | { status: 'failed'; error: string };

export function memoryExportText(entries: readonly { text: string }[]): string {
  return entries.map((entry) => `- ${entry.text}\n`).join('');
}

const FENCE = /^(```|~~~)/;
const HEADING = /^#{1,6}(\s|$)/;
const RULE = /^([-*_])(\s*\1){2,}$/;
const QUOTE = /^>\s?/;
const LIST_MARKER = /^(?:[-*+•·‧]|\d{1,3}[.)、．])\s+/u;
const TASK_BOX = /^\[[ xX]\]\s+/;

function lineText(raw: string): string {
  const line = raw.trim();
  if (!line || FENCE.test(line) || HEADING.test(line) || RULE.test(line)) return '';
  return cleanMemoryText(line.replace(QUOTE, '').replace(LIST_MARKER, '').replace(TASK_BOX, ''));
}

function jsonTexts(raw: string): string[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown }).entries)
      ? (parsed as { entries: unknown[] }).entries
      : null;
  if (!list) return null;
  return list.flatMap((item) => {
    if (typeof item === 'string') return [item];
    const text = item && typeof item === 'object' ? (item as { text?: unknown }).text : undefined;
    return typeof text === 'string' ? [text] : [];
  });
}

export function parseMemoryImport(raw: string): string[] {
  const text = raw.replace(/^﻿/, '');
  const trimmed = text.trim();
  const fromJson = /^[[{]/.test(trimmed) ? jsonTexts(trimmed) : null;
  const candidates = fromJson ? fromJson.map(cleanMemoryText) : text.split(/\r?\n/).map(lineText);
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = memoryDedupeKey(candidate);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildImportProposal(
  texts: readonly string[],
  existing: readonly { text: string }[],
  id: string,
): { proposal: MemoryCurateProposal; duplicates: number } {
  const known = new Set(existing.map((entry) => memoryDedupeKey(entry.text)));
  const fresh = texts.filter((text) => !known.has(memoryDedupeKey(text)));
  return {
    proposal: {
      id,
      providerUrl: '',
      changes: fresh.slice(0, MEMORY_IMPORT_MAX_ITEMS).map((text, index) => ({
        key: `c${index + 1}`,
        op: 'add' as const,
        ids: [],
        text,
        why: '',
        sure: true,
        before: [],
      })),
    },
    duplicates: texts.length - fresh.length,
  };
}
