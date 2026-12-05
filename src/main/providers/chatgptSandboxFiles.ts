import { decodePageImages, type GeneratedImage } from './generatedImages';

interface SandboxPicture {
  data?: unknown;
  width?: unknown;
  height?: unknown;
  sandbox?: unknown;
  label?: unknown;
}

export interface SandboxFiles {
  images: GeneratedImage[];
  paths: string[];
  labels: string[];
}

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

const EMPTIED_LINE = /^[\s>*_\-•·|]*(?:\d+[.)])?[\s>*_\-•·|]*$/;

function bareLine(line: string): string {
  return line.replace(/^[\s>*_\-•·|]*(?:\d+[.)]\s*)?/, '').replace(/[*_`]/g, '').trim();
}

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
  const before = text.split('\n');
  const kept = out.split('\n').filter((line, index) => line === before[index] || !EMPTIED_LINE.test(line));
  return kept.join('\n').replace(/\n{3,}/g, '\n\n');
}
