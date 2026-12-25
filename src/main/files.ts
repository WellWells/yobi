import { app } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fdir } from 'fdir';
import dayjs from 'dayjs';
import type { OutputFile } from '../shared/types';
import { latestTurnProvider, parseConversationDoc, visibleConversationText, visibleTurnText, withoutMarkerLines } from '../shared/conversationDoc';
import type { ConversationDoc, ConversationHeadingAliases, ConversationTurn } from '../shared/conversationDoc';
import { notionDocParts } from '../shared/notion/notionDoc';
import { plainNotionTitle } from '../shared/notion/notionDisplay';
import { withoutLeadingThreadMarker } from '../shared/conversationHistory';
import { searchConversations, type StoredConversation } from '../shared/conversationSearch';
import { folderOfRelativePath } from '../shared/conversationFolders';

type MarkdownHeadingAliases = ConversationHeadingAliases;

function createEmptyHeadingAliases(): MarkdownHeadingAliases {
  return {
    provider: new Set<string>(),
    time: new Set<string>(),
    prompt: new Set<string>(),
    response: new Set<string>(),
  };
}

export async function getOutputDir(): Promise<string> {
  const dir = app.isPackaged
    ? path.join(app.getPath('userData'), 'outputs')
    : path.resolve('./outputs');
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export function getLanguageDir(): string {
  if (!app.isPackaged) return path.resolve('language');
  return path.join(__dirname, '..', 'language');
}

export function getUserLanguageDir(): string {
  return path.join(app.getPath('userData'), 'languages');
}

type OutputFileCacheEntry = {
  mtimeMs: number;
  size: number;
  file: OutputFile;
};

const outputFileCache = new Map<string, OutputFileCacheEntry>();

export function compareOutputFilesByTime(a: OutputFile, b: OutputFile): number {
  if (a.timestamp && b.timestamp) {
    return b.timestamp.localeCompare(a.timestamp) || b.name.localeCompare(a.name);
  }
  if (a.timestamp) return -1;
  if (b.timestamp) return 1;
  return b.name.localeCompare(a.name);
}

export async function listOutputFiles(): Promise<OutputFile[]> {
  const dir = await getOutputDir();
  try {
    const headingAliases = await loadMarkdownHeadingAliases();
    const filePaths = await getOutputMarkdownPaths(dir);
    const files = await Promise.all(
      filePaths.map(async (filePath) => {
        try {
          const stat = await fs.stat(filePath);
          const cached = outputFileCache.get(filePath);
          if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
            return cached.file;
          }
          const content = await fs.readFile(filePath, 'utf-8');
          const file = inFolder(buildOutputFile(filePath, content, headingAliases), dir);
          outputFileCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, file });
          return file;
        } catch {
          return inFolder(buildOutputFile(filePath, '', headingAliases), dir);
        }
      }),
    );
    if (outputFileCache.size > filePaths.length) {
      const live = new Set(filePaths);
      for (const key of outputFileCache.keys()) {
        if (!live.has(key)) outputFileCache.delete(key);
      }
    }
    return files.sort(compareOutputFilesByTime);
  } catch {
    return [];
  }
}

export async function searchOutputFiles(query: string): Promise<OutputFile[]> {
  if (!query.trim()) return listOutputFiles();

  const dir = await getOutputDir();
  try {
    const headingAliases = await loadMarkdownHeadingAliases();
    const files = (await readOutputFiles(await getOutputMarkdownPaths(dir)))
      .map(({ path: filePath, content }) => searchableFile(filePath, content, headingAliases));
    return searchConversations(query, files, compareOutputFilesByTime)
      .map(({ item, piece }) => inFolder(piece ? { ...item, foundBy: piece } : item, dir));
  } catch {
    return [];
  }
}

export async function readOutputFiles(filePaths: readonly string[]): Promise<Array<{ path: string; content: string }>> {
  const files = await Promise.all(filePaths.map(async (filePath) => {
    try {
      return [{ path: filePath, content: await fs.readFile(filePath, 'utf-8') }];
    } catch {
      return [];
    }
  }));
  return files.flat();
}

export function inFolder(file: OutputFile, outputDir: string): OutputFile {
  const folder = folderOfRelativePath(path.relative(outputDir, file.path));
  return folder ? { ...file, folder } : file;
}

export async function getOutputMarkdownPaths(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const paths = await new fdir()
    .withFullPaths()
    .exclude((dirName) => dirName.startsWith('.'))
    .filter((entryPath, isDirectory) => isDirectory || (entryPath.endsWith('.md') && !path.basename(entryPath).startsWith('.')))
    .crawl(dir)
    .withPromise();
  return paths.sort((a, b) => path.basename(b).localeCompare(path.basename(a)));
}

function addHeadingAlias(aliasSet: Set<string>, value: unknown): void {
  if (typeof value !== 'string') return;
  const normalized = value.trim();
  if (!normalized) return;
  aliasSet.add(normalized);
}

let headingAliasesCache: MarkdownHeadingAliases | null = null;

export async function loadMarkdownHeadingAliases(): Promise<MarkdownHeadingAliases> {
  if (headingAliasesCache) return headingAliasesCache;
  const aliases = createEmptyHeadingAliases();
  const dirs = [
    getLanguageDir(),
    path.join(getLanguageDir(), 'community'),
    getUserLanguageDir(),
  ];
  await Promise.all(dirs.map((dir) => collectHeadingAliases(dir, aliases)));
  if (aliases.provider.size > 0 || aliases.time.size > 0) {
    headingAliasesCache = aliases;
  }
  return aliases;
}

async function collectHeadingAliases(langDir: string, aliases: MarkdownHeadingAliases): Promise<void> {
  try {
    const files = await fs.readdir(langDir);
    const langFiles = files.filter((fileName) => fileName.endsWith('.json'));
    await Promise.all(
      langFiles.map(async (fileName) => {
        try {
          const filePath = path.join(langDir, fileName);
          const raw = await fs.readFile(filePath, 'utf-8');
          const translations = JSON.parse(raw) as Record<string, unknown>;
          addHeadingAlias(aliases.provider, translations['md.provider']);
          addHeadingAlias(aliases.time, translations['md.timestamp']);
          addHeadingAlias(aliases.prompt, translations['md.prompt']);
          addHeadingAlias(aliases.response, translations['md.response']);
        } catch {
        }
      }),
    );
  } catch {
  }
}

function extractMetaByAliases(content: string, headingAliases: Set<string>): string | null {
  if (headingAliases.size === 0) return null;
  const normalized = content.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const headingMatch = lines[i].trim().match(/^##\s+(.+)$/);
    if (!headingMatch) continue;
    if (!headingAliases.has(headingMatch[1].trim())) continue;
    const sectionLines: string[] = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      if (/^##\s+/.test(lines[j]) || /^<!--\s*yobi:/.test(lines[j].trim())) break;
      sectionLines.push(lines[j]);
    }
    const sectionValue = sectionLines.join('\n').trim();
    return sectionValue || null;
  }
  return null;
}

export function readOutputFile(
  filePath: string,
  content: string,
  headingAliases: MarkdownHeadingAliases,
): { file: OutputFile; doc: ConversationDoc | null } {
  const name = path.basename(filePath);
  const shown = withoutLeadingThreadMarker(content);
  const firstLine = shown.split('\n')[0]?.trim() ?? '';
  const h1Match = firstLine.match(/^#\s+(.+)$/);
  const doc = content ? parseConversationDoc(content, headingAliases) : null;
  const notion = doc?.thread.notion && notionDocParts(content) ? doc.thread.notion : null;
  if (notion) {
    return {
      file: {
        name,
        path: filePath,
        timestamp: toIsoTimestamp(notion.at) || extractTimestampFromFileName(name),
        preview: h1Match ? plainNotionTitle(h1Match[1] ?? '') || name : name,
        provider: 'Notion',
        turns: 1,
        notion: true,
        ...(doc?.thread.pinned === true ? { pinned: true as const } : {}),
        ...withCreatedAt(extractTimestampFromFileName(name)),
      },
      doc,
    };
  }
  const provider = latestTurnProvider(doc?.turns ?? [])
    ?? extractMetaByAliases(content, headingAliases.provider);
  const timestamp = latestTurnTimestamp(doc?.turns ?? [])
    || extractTimestampFromContent(content, headingAliases.time)
    || extractTimestampFromFileName(name);
  const preview = h1Match
    ? h1Match[1]
    : (withoutMarkerLines(shown).slice(0, 200).replace(/\n/g, ' ').trim() || name);

  return {
    file: {
      name,
      path: filePath,
      timestamp,
      preview,
      provider: provider || undefined,
      turns: Math.max(1, doc?.turns.length ?? 0),
      ...(doc?.thread.pinned === true ? { pinned: true as const } : {}),
      ...withCreatedAt(conversationCreatedAt(
        doc?.turns ?? [],
        extractTimestampFromContent(content, headingAliases.time),
        extractTimestampFromFileName(name),
      )),
    },
    doc,
  };
}

export function buildOutputFile(filePath: string, content: string, headingAliases: MarkdownHeadingAliases): OutputFile {
  return readOutputFile(filePath, content, headingAliases).file;
}

export function searchableFile(
  filePath: string,
  content: string,
  headingAliases: MarkdownHeadingAliases,
): StoredConversation<OutputFile> {
  return {
    raw: `${path.basename(filePath)}\n${content}`,
    read: () => {
      const { file, doc } = readOutputFile(filePath, content, headingAliases);
      const visible = content ? visibleConversationText(content, headingAliases, doc ?? undefined) : '';
      return {
        item: file,
        title: file.preview,
        turns: doc?.turns.map(visibleTurnText) ?? [],
        text: [file.preview, file.provider ?? '', visible].join('\n'),
      };
    },
  };
}

export function safeFileStem(title: string): string {
  return title
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export function buildSafeFileNameFromTitle(title: string): string {
  return safeFileStem(title) || 'untitled';
}

export async function getUniquePath(desiredPath: string, originalPath: string): Promise<string> {
  if (desiredPath.toLowerCase() === originalPath.toLowerCase()) return originalPath;
  const dir = path.dirname(desiredPath);
  const ext = path.extname(desiredPath);
  const stem = path.basename(desiredPath, ext);
  let candidate = desiredPath;
  let idx = 2;
  while (existsSync(candidate) && candidate.toLowerCase() !== originalPath.toLowerCase()) {
    candidate = path.join(dir, `${stem} (${idx})${ext}`);
    idx += 1;
  }
  return candidate;
}

function extractTimestampFromFileName(name: string): string {
  const match = name.match(/(\d{4})-(\d{2})-(\d{2})[-_](\d{2})-(\d{2})-(\d{2})/);
  if (!match) return '';
  const [, year, month, day, hour, minute, second] = match;
  return toIsoTimestamp(`${year}-${month}-${day}T${hour}:${minute}:${second}`);
}

function latestTurnTimestamp(turns: readonly ConversationTurn[]): string {
  let latest = '';
  for (const turn of turns) {
    const stamp = typeof turn.meta.t === 'string' ? toIsoTimestamp(turn.meta.t) : '';
    if (stamp > latest) latest = stamp;
  }
  return latest;
}

export function conversationCreatedAt(
  turns: readonly Pick<ConversationTurn, 'meta'>[],
  sectionTime: string,
  fileNameTime: string,
): string {
  let earliest = '';
  for (const turn of turns) {
    const stamp = typeof turn.meta.t === 'string' ? toIsoTimestamp(turn.meta.t) : '';
    if (stamp && (!earliest || stamp < earliest)) earliest = stamp;
  }
  return earliest || sectionTime || fileNameTime;
}

function withCreatedAt(createdAt: string): { createdAt?: string } {
  return createdAt ? { createdAt } : {};
}

function extractTimestampFromContent(content: string, timestampHeadingAliases: Set<string>): string {
  const raw = extractMetaByAliases(content, timestampHeadingAliases);
  return toIsoTimestamp(raw ?? '');
}

function toIsoTimestamp(raw: string): string {
  const normalized = raw.trim();
  if (!normalized) return '';
  const parsed = dayjs(normalized);
  if (parsed.isValid()) return parsed.toISOString();
  const fallbackParsed = dayjs(normalized.replace(' ', 'T'));
  return fallbackParsed.isValid() ? fallbackParsed.toISOString() : '';
}

export function buildSnapshotFileName(): string {
  return `${dayjs().format('YYYYMMDD-HHmmss')}-snapshot`;
}
