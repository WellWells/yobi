import type { SkillTextFiles } from '../../shared/skillAuthoring';
import type { Validation } from '../flow/agent/structuredLlm';

export interface DraftReply {
  questions: string[];
  files: SkillTextFiles;
}

const QUESTIONS_MAX = 3;

const MARKER = /^\s*(?:\*\*)?\s*(?:(?:\\?<){3}|(?:\\?@){3})\s*(ANALYSIS|QUESTIONS|END\b[^<>@]*?|\/\s*FILE[^<>@]*?|FILE(?:\s*:\s*|\s+)(.+?))\s*(?:(?:\\?>){3}|(?:\\?@){3})\s*(?:\*\*)?\s*\\?\s*$/i;
const LONE_FENCE = /^\s*(`{3,}|~{3,})\s*$/;
const FENCE_OPEN = /^\s*(`{2,}|~{3,})[^`~]*$/;
const FENCE_DEBRIS = /^\s*(?:`{2,}|~{3,})[^\w\s`~]*\s*$/;

interface Section {
  kind: 'skipped' | 'questions' | 'file';
  path: string;
  lines: string[];
}

export function unfence(lines: readonly string[]): string {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].trim()) start += 1;
  while (end > start && !lines[end - 1].trim()) end -= 1;
  const open = lines[start]?.match(FENCE_OPEN);
  if (open) {
    start += 1;
    end = closingFence(lines, start, end, open[1][0]);
  } else {
    while (end > start && (FENCE_DEBRIS.test(lines[end - 1]) || !lines[end - 1].trim())) end -= 1;
  }
  return lines.slice(start, end).join('\n');
}

function closingFence(lines: readonly string[], start: number, end: number, fenceChar: string): number {
  if (end > start && FENCE_DEBRIS.test(lines[end - 1])) return end - 1;
  for (let i = end - 1; i >= start; i--) {
    if (lines[i].match(LONE_FENCE)?.[1][0] === fenceChar) return i;
  }
  return end;
}

export function draftPath(raw: string): string | null {
  const rel = raw.trim().replace(/^[`'"]+|[`'"]+$/g, '').replace(/\\([_\-.*[\]()#+!])/g, '$1').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!rel || rel.startsWith('/') || /^[a-z]:/i.test(rel) || rel.split('/').some((part) => part === '..' || part === '')) return null;
  return rel;
}

const GLUED_MARKER = /^(\s*(?:`{2,}|~{3,}))(\s*(?:\\?[@<]){3}.*)$/;

function sections(raw: string): Section[] {
  const found: Section[] = [];
  let current: Section | null = null;
  const lines = raw.replace(/\r\n?/g, '\n').split('\n').flatMap((line) => {
    const glued = line.match(GLUED_MARKER);
    return glued ? [glued[1], glued[2]] : [line];
  });
  for (const line of lines) {
    const marker = line.match(MARKER);
    if (!marker) {
      current?.lines.push(line);
      continue;
    }
    const word = marker[1].toUpperCase();
    if (word.startsWith('END') || word.startsWith('/')) {
      current = null;
      continue;
    }
    const kind = word === 'ANALYSIS' ? 'skipped' : word === 'QUESTIONS' ? 'questions' : 'file';
    current = { kind, path: kind === 'file' ? marker[2] ?? '' : '', lines: [] };
    found.push(current);
  }
  return found;
}

function questionsOf(lines: readonly string[]): string[] {
  return unfence(lines)
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)、]|Q\d+[:.)])\s*/i, '').trim())
    .filter(Boolean)
    .slice(0, QUESTIONS_MAX);
}

export function parseDraftReply(raw: string): Validation<DraftReply> {
  const found = sections(raw);
  const files: SkillTextFiles = {};
  for (const section of found) {
    if (section.kind !== 'file') continue;
    const rel = draftPath(section.path);
    if (!rel) return { ok: false, error: `"${section.path.trim()}" is not a path inside the skill folder: write paths like scripts/x.mjs.` };
    const content = unfence(section.lines);
    files[rel] = content.endsWith('\n') ? content : `${content}\n`;
  }
  const questions = found.filter((section) => section.kind === 'questions').flatMap((section) => questionsOf(section.lines)).slice(0, QUESTIONS_MAX);
  if (Object.keys(files).length === 0 && questions.length === 0) {
    return { ok: false, error: 'The reply has no @@@ FILE path @@@ blocks. Write one per file, each in a code fence, then @@@ END @@@.' };
  }
  return { ok: true, value: { questions, files } };
}
