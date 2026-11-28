import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

/*
 * The long text a built-in analysis is about (a film's subtitles, `material`, a built-in field
 * only), when the whole prompt is more than a web provider's input takes. Cutting it from its end
 * would lose the instructions and the task, which stand after the text. Two ways out, in order:
 *
 * - the text goes as an attached file and the prompt points at it, where the provider takes files;
 * - the text itself is cut to what fits, with a line saying so, and everything written around it
 *   stays whole — when the provider takes no files, or would not take this one.
 */

/** The file the text is attached as. Named for what the prompt calls it. */
export const MATERIAL_FILE_NAME = 'transcript.txt';

/** What stands in the prompt where the text was, once it is attached. */
export const MATERIAL_POINTER = `[The full text is in the attached file ${MATERIAL_FILE_NAME}. Read all of it, to its last line, before answering.]`;

/** Where `material` stands in `prompt`: the text before and after it, or null when the prompt does not hold it. */
function around(prompt: string, material: string): { head: string; tail: string } | null {
  const at = material ? prompt.indexOf(material) : -1;
  return at < 0 ? null : { head: prompt.slice(0, at), tail: prompt.slice(at + material.length) };
}

/** The prompt with the text taken out and the pointer to its file in its place; null when the prompt does not hold the text. */
export function promptWithAttachedMaterial(prompt: string, material: string): string | null {
  const parts = around(prompt, material);
  return parts ? `${parts.head}${MATERIAL_POINTER}${parts.tail}` : null;
}

function cutNote(keptLines: number, totalLines: number): string {
  return `\n[The text was cut here to fit: ${keptLines} of its ${totalLines} lines are above. It goes on after this line, unread.]`;
}

/** The longest start of `text` within `length` characters that ends at a line's end; the plain cut when it has no line break there. */
function wholeLines(text: string, length: number): string {
  const cut = text.slice(0, length);
  const lineEnd = cut.lastIndexOf('\n');
  return lineEnd > 0 ? cut.slice(0, lineEnd) : cut;
}

/**
 * The prompt with the text cut to the most that `fits` lets through, whole lines only, a note in
 * its place saying how much is there. Null when the prompt does not hold the text, or when even
 * without any of it the prompt does not fit (the caller then sends it unchanged).
 */
export function promptWithCutMaterial(prompt: string, material: string, fits: (prompt: string) => boolean): { prompt: string; keptChars: number } | null {
  const parts = around(prompt, material);
  if (!parts) return null;
  const totalLines = material.split('\n').length;
  const build = (length: number): { prompt: string; keptChars: number } => {
    const kept = wholeLines(material, length);
    return { prompt: `${parts.head}${kept}${cutNote(kept ? kept.split('\n').length : 0, totalLines)}${parts.tail}`, keptChars: kept.length };
  };
  if (!fits(build(0).prompt)) return null;
  let lo = 0;
  let hi = material.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(build(mid).prompt)) lo = mid;
    else hi = mid - 1;
  }
  return build(lo);
}

export interface MaterialFile {
  dir: string;
  file: string;
}

/** The text written to a file of its own, in a folder made for this step alone. */
export async function writeMaterialFile(material: string): Promise<MaterialFile> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'yobi-llm-material-')));
  const file = path.join(dir, MATERIAL_FILE_NAME);
  await fs.writeFile(file, material, 'utf8');
  return { dir, file };
}

export async function removeMaterialFile(dir: string): Promise<void> {
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}
