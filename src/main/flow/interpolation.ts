import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { extractTemplateVariables } from '../../shared/templateVariables';
import { looksLikeWebUrl, parseJsonStringArray, splitUrlListText } from '../../shared/urlRows';

export { isFileOutputStep } from '../../shared/fileOutputStep';
export { interpolateCode } from './codeInterpolation';

export function interpolate(template: string, context: Map<string, string>): string {
  return template.replace(/\{\{([^}]+)\}\}/g, (_, varName: string) => {
    return context.get(varName.trim()) ?? '';
  });
}

export function interpolateConfig(
  config: Record<string, string>,
  context: Map<string, string>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(config)) {
    result[key] = interpolate(value, context);
  }
  return result;
}

export function interpolateBrowserUrls(template: string, context: Map<string, string>): string {
  const rows = parseJsonStringArray(template);
  if (!rows) return interpolate(template, context);
  const resolved = rows.flatMap((row) => {
    const value = interpolate(row, context);
    if (!/^\s*\{\{[^{}]+\}\}\s*$/.test(row)) return [value];
    const expanded = parseJsonStringArray(value);
    if (expanded) return expanded.length > 0 ? expanded : [''];
    const pieces = splitUrlListText(value);
    if (pieces.length < 2) return [value];
    const urls = pieces.filter(looksLikeWebUrl);
    return urls.length > 0 ? urls : [''];
  });
  return JSON.stringify(resolved);
}

export function inferTelegramSendAs(filePath: string): 'photo' | 'video' | 'audio' | 'document' | 'auto' {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp' || ext === '.gif') {
    return 'photo';
  }
  if (ext === '.mp4') return 'video';
  if (ext === '.mp3' || ext === '.m4a') return 'audio';
  if (ext === '') return 'auto';
  return 'document';
}

export const PRODUCED_FILES_KEY = '__producedFiles';

interface RunVariables extends Map<string, string> {
  setProducedFiles?: (list: string) => void;
}

export function recordProducedFile(context: RunVariables, filePath: string): void {
  const paths = filePath.split(/\r?\n/).map((p) => p.trim()).filter(Boolean);
  if (paths.length === 0) return;
  const list = getProducedFiles(context);
  const added = paths.filter((p) => !list.includes(p));
  if (added.length === 0) return;
  const next = JSON.stringify([...list, ...added]);
  if (context.setProducedFiles) context.setProducedFiles(next);
  else context.set(PRODUCED_FILES_KEY, next);
}

export function getProducedFiles(context: Map<string, string>): string[] {
  const prev = context.get(PRODUCED_FILES_KEY);
  if (!prev) return [];
  try {
    const parsed: unknown = JSON.parse(prev);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export { extractTemplateVariables };

async function isExistingFilePath(value: string): Promise<boolean> {
  const filePath = value.trim();
  if (!filePath) return false;
  if (/^[\\/]{2}/.test(filePath)) return false;
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile();
  } catch {
    return false;
  }
}

export async function resolveMagicUploadFile(
  template: string,
  context: Map<string, string>,
): Promise<{ variable: string; filePath: string } | null> {
  const variables = extractTemplateVariables(template);
  for (const variable of variables) {
    const value = context.get(variable)?.trim() ?? '';
    if (!value) continue;
    if (await isExistingFilePath(value)) {
      return { variable, filePath: value };
    }
  }
  return null;
}
