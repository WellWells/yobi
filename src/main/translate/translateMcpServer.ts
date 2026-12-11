import * as path from 'node:path';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { RelayedToolResult, ToolError, createToolServer, type ToolServer } from '../mcp/inProcessServer';
import { ALSO_NAMED } from '../mcp/schemaAliases';
import { engineLanguage, type EngineLanguage } from './engineLanguages';
import { SUBTITLE_EXTENSIONS, decodeSubtitle, parseSubtitle, renderSubtitle, subtitleKind } from './subtitleDocument';
import { runSubtitleBatch, type BatchDeps, type OneSaved } from './subtitleBatch';
import { translatedFileName } from './subtitleNames';
import { SAVE_BESIDE_SOURCE_ARG } from './translateLimits';
import { TranslateFailure, type TranslateInput, type TranslateOutput, type Translator } from './translateService';

export const TRANSLATE_SERVER_NAME = 'Free Translate';

export interface SavedSubtitle {
  name: string;
  file: string;
  where: 'beside' | 'workspace';
  why?: string;
}

export interface TranslateMcpDeps extends BatchDeps {
  translate: Translator;
  fileSize: (file: string) => Promise<number>;
  readFile: (file: string) => Promise<Uint8Array>;
  isFolder: (target: string) => Promise<boolean>;
  saveOutput: (fileName: string, content: string, besideDir?: string, batchFolder?: string) => Promise<SavedSubtitle>;
}

const TEXT_MAX_CHARS = 10_000;
const SUBTITLE_MAX_BYTES = 5 * 1024 * 1024;
const SUBTITLE_MAX_LINES = 20_000;
const BOM = '﻿';
const WORKSPACE = 'the workspace folder (Downloads/Yobi)';

export const MT_NOTE = 'Machine translation, line by line with no context: names, slang and wordplay can come out wrong. Tell the user it is a quick draft.';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;

const TO = { type: 'string', description: 'Target language: zh-TW, zh-CN, en, ja, ko…', [ALSO_NAMED]: ['target', 'target_language', 'target_lang', 'language', 'lang'] };
const FROM = { type: 'string', description: 'Source language; blank = detect', [ALSO_NAMED]: ['source', 'source_language', 'source_lang'] };

export const TRANSLATE_TOOLS: Tool[] = [
  {
    name: 'translate_text',
    description: `Free Microsoft machine translation (text leaves this PC), for long text or on request; translate short passages yourself. It has no sense of the surrounding lines, so names, tone and jokes can come out wrong; do not send private text unless the user asked. Up to ${TEXT_MAX_CHARS} characters.`,
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The text; each line is translated on its own', [ALSO_NAMED]: ['content', 'input', 'source_text', 'lines'] },
        to: TO,
        from: FROM,
      },
      required: ['text', 'to'],
    },
    annotations: { title: 'Translate text', idempotentHint: true, ...READ_ONLY },
  },
  {
    name: 'translate_subtitle',
    description: `Translate a subtitle file or folder by path with free Microsoft machine translation (text leaves this PC); never paste its lines. Takes ${SUBTITLE_EXTENSIONS.join(' ')}; keeps every time code, saves a new file beside the original (never overwriting; ${WORKSPACE} where that is not allowed) and returns its path for you to tell the user. A folder takes every matching file directly in it, in name order, and skips those already translated, so calling again continues.`,
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'A subtitle file, or a folder: every subtitle file directly in it', [ALSO_NAMED]: ['file', 'file_path', 'filename', 'subtitle', 'folder', 'directory', 'dir'] },
        pattern: { type: 'string', description: 'With a folder: file names to take, e.g. *.eng.srt; blank = every subtitle file', [ALSO_NAMED]: ['glob', 'filter'] },
        to: TO,
        from: FROM,
        bilingual: { type: 'boolean', description: 'true = keep the original under each translation' },
      },
      required: ['path', 'to'],
    },
    annotations: { title: 'Translate a subtitle file', idempotentHint: false, ...READ_ONLY },
  },
];

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing required argument: ${field}`);
  return value;
}

function languageArg(value: unknown, field: string): EngineLanguage {
  const language = engineLanguage(requireString(value, field));
  if (language) return language;
  throw new ToolError('invalid_language', `"${String(value).slice(0, 40)}" is not a language code. Use one such as zh-TW, zh-CN, en, ja or ko.`);
}

function sourceArg(value: unknown): EngineLanguage | null {
  return typeof value === 'string' && value.trim() ? languageArg(value, 'from') : null;
}

function requestOf(args: Record<string, unknown>, lines: readonly string[], signal: AbortSignal): TranslateInput {
  return { lines, to: languageArg(args.to, 'to'), from: sourceArg(args.from), signal };
}

async function run(deps: TranslateMcpDeps, input: TranslateInput): Promise<TranslateOutput> {
  try {
    return await deps.translate(input);
  } catch (err) {
    if (!(err instanceof TranslateFailure)) throw err;
    throw new ToolError('translate_failed', err.message, { translated: err.done, total: err.total });
  }
}

async function translateText(deps: TranslateMcpDeps, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const text = requireString(args.text, 'text');
  if (text.length > TEXT_MAX_CHARS) {
    throw new ToolError('too_long', `${text.length} characters is over the ${TEXT_MAX_CHARS} one call takes. Split the text and send the parts in turn.`);
  }
  const input = requestOf(args, text.split(/\r?\n/), signal);
  const result = await run(deps, input);
  return { translation: result.lines.join('\n'), to: input.to.tag, note: MT_NOTE };
}

async function subtitleBytes(deps: TranslateMcpDeps, file: string): Promise<Uint8Array> {
  const name = path.basename(file);
  try {
    if (await deps.fileSize(file) > SUBTITLE_MAX_BYTES) throw new ToolError('too_large', `"${name}" is over ${SUBTITLE_MAX_BYTES / 1024 / 1024} MB, too large to be one subtitle file.`);
    return await deps.readFile(file);
  } catch (err) {
    if (err instanceof ToolError) throw err;
    throw new ToolError('file_not_found', `"${name}" could not be read. Tell the user it was not found; never translate a different file in its place.`);
  }
}

interface OneResult {
  saved: SavedSubtitle;
  lines: number;
  translated: number;
}

async function translateOne(deps: TranslateMcpDeps, file: string, fileName: string, besideDir: string | undefined, args: Record<string, unknown>, signal: AbortSignal, batchFolder?: string): Promise<OneResult> {
  const kind = subtitleKind(file);
  if (!kind) throw new ToolError('unsupported_file', `Not a subtitle file. These work: ${SUBTITLE_EXTENSIONS.join(', ')}.`);
  const text = decodeSubtitle(await subtitleBytes(deps, file));
  if (text === null) throw new ToolError('unsupported_encoding', 'The file is not UTF-8 or UTF-16. Ask the user to save it as UTF-8 and try again.');
  const doc = parseSubtitle(kind, text);
  if (doc.spans.length === 0) throw new ToolError('no_subtitles', 'No subtitle lines were found in this file.');
  if (doc.spans.length > SUBTITLE_MAX_LINES) throw new ToolError('too_large', `${doc.spans.length} lines is over the ${SUBTITLE_MAX_LINES} one call takes.`);
  const input = requestOf(args, doc.spans.map((span) => span.text), signal);
  const result = await run(deps, input);
  if (result.changed === 0) throw new ToolError('nothing_translated', `Every line came back unchanged, so the file is probably already in ${input.to.tag}. Nothing was saved.`);
  const rendered = renderSubtitle(doc, result.lines, args.bilingual === true);
  const saved = await deps.saveOutput(fileName, path.extname(file).toLowerCase() === '.vtt' ? rendered : `${BOM}${rendered}`, besideDir, batchFolder);
  return { saved, lines: doc.spans.length, translated: result.changed };
}

function folderLabel(saved: SavedSubtitle): Record<string, string> {
  return saved.where === 'beside' ? { folder: 'beside the original' } : { folder: WORKSPACE, ...(saved.why ? { why: saved.why } : {}) };
}

async function translateSubtitle(deps: TranslateMcpDeps, args: Record<string, unknown>, signal: AbortSignal): Promise<RelayedToolResult | Record<string, unknown>> {
  const target = requireString(args.path, 'path').trim();
  const beside = args[SAVE_BESIDE_SOURCE_ARG] === true;
  const to = languageArg(args.to, 'to');
  const from = sourceArg(args.from);
  if (await deps.isFolder(target)) {
    const body = await runSubtitleBatch(deps, {
      folder: target,
      pattern: typeof args.pattern === 'string' ? args.pattern : '',
      toTag: to.tag,
      fromTag: from?.tag ?? null,
      beside,
      signal,
      translateOne: async (file, fileName, besideDir): Promise<OneSaved> => {
        const one = await translateOne(deps, file, fileName, besideDir, args, signal, target);
        const savedAs = one.saved.where === 'beside' ? path.basename(one.saved.file) : one.saved.name;
        return { saved_as: savedAs, where: one.saved.where, ...(one.saved.why ? { why: one.saved.why } : {}), lines: one.lines, translated: one.translated };
      },
    });
    return { ...body, note: MT_NOTE };
  }
  const one = await translateOne(deps, target, translatedFileName(target, to.tag, from?.tag), beside ? path.dirname(target) : undefined, args, signal);
  const body = {
    saved_as: one.saved.name,
    ...folderLabel(one.saved),
    lines: one.lines,
    translated: one.translated,
    unchanged: one.lines - one.translated,
    to: to.tag,
    note: MT_NOTE,
  };
  return new RelayedToolResult({ content: [{ type: 'text', text: JSON.stringify(body) }] }, [one.saved.file]);
}

export function createTranslateMcpServer(deps: TranslateMcpDeps): ToolServer {
  return createToolServer({
    name: TRANSLATE_SERVER_NAME,
    tools: TRANSLATE_TOOLS,
    dispatch: async (toolName, args, signal) => {
      switch (toolName) {
        case 'translate_text': return translateText(deps, args, signal);
        case 'translate_subtitle': return translateSubtitle(deps, args, signal);
        default: throw new Error(`Unknown tool: ${toolName}`);
      }
    },
  });
}
