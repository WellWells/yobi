import { CAPTURE_PALETTES } from '../capturePalettes';
import { parseLlmExportFormats } from '../captureFormats';
import { hasReference } from './read';
import type { ActionDef, ActionIssue } from './types';

const EXPORT_WIDTHS = ['720', '1000', '1200'] as const;
const PALETTE_KEYS = new Set<string>(CAPTURE_PALETTES.map((palette) => palette.key));

function literal(raw: string | undefined): string | null {
  const value = (raw ?? '').trim();
  return value === '' || hasReference(value) ? null : value;
}

export const LLM_ACTION = {
  type: 'llm',
  retiredKeys: ['background'],
  builtinKeys: ['imageUrls', 'answerCache', 'progress', 'material'],
  params: [
    { key: 'imageCompression', type: { kind: 'text' }, model: 'image files: original|optimized|max|500KB; blank inherits', labelKey: 'imageTools.compression' },
    { key: 'prompt', type: { kind: 'text' }, required: true, model: 'the prompt text; may embed {{variables}}', labelKey: 'flow.skill.llm.prompt' },
    {
      key: 'useTools',
      type: { kind: 'flag' },
      model: '"true" = it looks things up itself (web, installed skills); slow. Only when no other step gets the data or the user names a skill',
      labelKey: 'flow.skill.llm.useTools',
    },
    { key: 'skill', type: { kind: 'text' }, model: 'with useTools: the skill the user named', labelKey: 'flow.skill.llm.skill' },
    { key: 'provider', type: { kind: 'text' }, model: 'provider URL, one of [{{providers}}] or "" = default', labelKey: 'flow.skill.llm.provider' },
    {
      key: 'saveToHistory',
      type: { kind: 'flag', afterReferences: true },
      model: '"true" also saves the answer as a Markdown history file',
      labelKey: 'flow.skill.llm.saveToHistory',
    },
    {
      key: 'emitFailFlag',
      type: { kind: 'flag' },
      model: '"true" sets .isFailed=1 on failure and continues instead of aborting',
      labelKey: 'flow.skill.llm.emitFailFlag',
    },
    {
      key: 'useMemory',
      type: { kind: 'flag', afterReferences: true },
      model: '"true" adds the flow memory to the prompt; the model appends to it with a "new_memory:" line',
      labelKey: 'flow.skill.llm.useMemory',
    },
    {
      key: 'useUserMemory',
      type: { kind: 'flag', afterReferences: true },
      model: '"true" adds what Yobi remembers about the user (read-only); only when the result goes to the user themself',
      labelKey: 'flow.skill.llm.useUserMemory',
    },
    {
      key: 'attachments',
      type: { kind: 'text' },
      model: "local file paths, comma/newline-separated (e.g. {{file}}): this run's files or ones in the app output folder. Uploads: {{uploaders}}; others send text only",
      labelKey: 'flow.skill.llm.attachments',
    },
    {
      key: 'exportFormat',
      type: { kind: 'multi', values: ['png', 'webp', 'pdf'] },
      model: 'comma-separated png|webp|pdf (e.g. "png,pdf"); "" = text only',
      labelKey: 'flow.skill.llm.exportFormat',
    },
    { key: 'exportWidth', type: { kind: 'text' }, model: '720 (phone)|1000 (standard)|1200 (wide); blank = Card style width', labelKey: 'capture.size' },
    {
      key: 'exportTitle',
      type: { kind: 'text' },
      model: 'export heading, accepts {{variables}}; blank = the heading the answer opens with',
      labelKey: 'flow.skill.utility.export.title',
    },
    { key: 'exportFileName', type: { kind: 'text' }, model: 'file name stem; blank = a unique name', labelKey: 'capture.fileName' },
    {
      key: 'exportShowProvider',
      type: { kind: 'flag', defaultOn: true, afterReferences: true },
      model: '"false" hides the provider on the export',
      labelKey: 'capture.showProvider',
    },
    {
      key: 'exportShowTimestamp',
      type: { kind: 'flag', defaultOn: true, afterReferences: true },
      model: '"false" hides the export time',
      labelKey: 'capture.showTimestamp',
    },
    {
      key: 'palette',
      type: { kind: 'text' },
      model: "export colour theme — dark: aurora|mint|rose|ocean|sunset|forest|violet|steel|ember; light: dawn|mist|sand|sage|sky|peach|lavender|linen (blank = the user's Card style setting)",
      labelKey: 'common.background',
    },
  ],
  check(config: Readonly<Record<string, string>>): ActionIssue[] {
    const issues: ActionIssue[] = [];
    const width = literal(config.exportWidth);
    if (width !== null && !(EXPORT_WIDTHS as readonly string[]).includes(width)) {
      issues.push({ key: 'exportWidth', code: 'llmExportWidth', problem: `must be ${EXPORT_WIDTHS.map((value) => `"${value}"`).join(', ')} or blank` });
    }
    const palette = literal(config.palette);
    if (palette !== null && !PALETTE_KEYS.has(palette)) {
      issues.push({ key: 'palette', code: 'llmPalette', problem: 'must be one of the colour themes listed, or blank' });
    }
    return issues;
  },
  outputs(config: Readonly<Record<string, string>>): readonly string[] {
    const formats = parseLlmExportFormats(config.exportFormat);
    const flags = [...(config.useTools === 'true' ? ['isPartial'] : []), ...(config.emitFailFlag === 'true' ? ['isFailed'] : [])];
    if (formats.length === 0) return ['text', ...flags];
    const files = [...new Set([...formats, ...(formats.some((format) => format !== 'pdf') ? ['pdf'] : [])])];
    return ['text', 'file', ...files, ...flags];
  },
} as const satisfies ActionDef;
