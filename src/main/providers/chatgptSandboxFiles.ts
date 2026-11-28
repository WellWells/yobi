import { decodePageImages, type GeneratedImage } from './generatedImages';

/**
 * Pictures ChatGPT's code runner made and the answer links as `sandbox:/mnt/data/<name>` (read in
 * the page by `readSandboxPictures`, `chatgptReadScript.ts`). Kept apart from `chatgpt.ts` so the
 * text side needs no Electron.
 */

interface SandboxPicture {
  data?: unknown;
  width?: unknown;
  height?: unknown;
  sandbox?: unknown;
  label?: unknown;
}

/** The pictures that came back, the sandbox paths they came from and their links' words. */
export interface SandboxFiles {
  images: GeneratedImage[];
  paths: string[];
  labels: string[];
}

/** The sandbox pictures that really are pictures by their bytes, and the paths those came from. */
export function decodeSandboxPictures(raw: unknown): SandboxFiles {
  if (!Array.isArray(raw)) return { images: [], paths: [], labels: [] };
  const images: GeneratedImage[] = [];
  const paths: string[] = [];
  const labels: string[] = [];
  for (const item of raw as SandboxPicture[]) {
    if (!item || typeof item.sandbox !== 'string') continue;
    const [image] = decodePageImages([item]);
    if (!image) continue;
    images.push(image);
    paths.push(item.sandbox);
    if (typeof item.label === 'string' && item.label.trim()) labels.push(item.label.trim());
  }
  return { images, paths, labels };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A line left with nothing but list or emphasis marks once its link is gone. */
const EMPTIED_LINE = /^[\s>*_\-•·|]*(?:\d+[.)])?[\s>*_\-•·|]*$/;

/** A line's words without list and emphasis marks. */
function bareLine(line: string): string {
  return line.replace(/^[\s>*_\-•·|]*(?:\d+[.)]\s*)?/, '').replace(/[*_`]/g, '').trim();
}

/**
 * The answer without its links to the sandbox files that came back (`[Download GIF](sandbox:/mnt/…)`):
 * outside ChatGPT's page such a link opens nothing, and the picture is shown with the answer. A
 * line that held only the link goes too. Links to files that did not come back stay as written.
 * The page's copy button can give only the link's words on a line of their own: such a line goes
 * as well, a line with more words stays.
 */
export function withoutSandboxLinks(text: string, files: Pick<SandboxFiles, 'paths' | 'labels'>): string {
  const { paths, labels } = files;
  const words = new Set(labels.map((label) => bareLine(label)).filter(Boolean));
  if (words.size > 0) {
    const lines = text.split('\n');
    const kept = lines.filter((line) => !words.has(bareLine(line)));
    if (kept.length !== lines.length) text = kept.join('\n').replace(/\n{3,}/g, '\n\n');
  }
  if (paths.length === 0 || !text.includes('sandbox:')) return text;
  let out = text;
  for (const sandboxPath of new Set(paths)) {
    const target = `sandbox:${escapeRegExp(sandboxPath)}`;
    out = out
      .replace(new RegExp(`!?\\[[^\\]\\n]*\\]\\(\\s*<?${target}>?(?:\\s+"[^"\\n]*")?\\s*\\)`, 'g'), '')
      .replace(new RegExp(`${target}(?![\\w.-])`, 'g'), '');
  }
  // The links never span a line break, so the lines still pair up one to one.
  const before = text.split('\n');
  const kept = out.split('\n').filter((line, index) => line === before[index] || !EMPTIED_LINE.test(line));
  return kept.join('\n').replace(/\n{3,}/g, '\n\n');
}
