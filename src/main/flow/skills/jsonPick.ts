export type Json = Record<string, unknown>;

export function obj(value: unknown): Json | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Json : undefined;
}

export function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function findJson(values: readonly unknown[], match: (node: Json) => boolean, maxDepth = 40): Json | undefined {
  const stack: Array<[unknown, number]> = values.map((value) => [value, 0] as [unknown, number]).reverse();
  while (stack.length > 0) {
    const [value, depth] = stack.pop()!;
    if (!value || typeof value !== 'object') continue;
    const children = Array.isArray(value) ? value : Object.values(value);
    if (!Array.isArray(value) && match(value as Json)) return value as Json;
    if (depth >= maxDepth) continue;
    for (let i = children.length - 1; i >= 0; i--) stack.push([children[i], depth + 1]);
  }
  return undefined;
}

const ALL_SCRIPTS_RE = /<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/g;
const SJS_SCRIPTS_RE = /<script type="application\/json"[^>]*\bdata-sjs\b[^>]*>([\s\S]*?)<\/script>/g;

export interface ScriptJsonOptions {
  sjsOnly: boolean;
  marker?: string | readonly string[];
}

function markedBy(block: string, marker: string | readonly string[]): boolean {
  return typeof marker === 'string' ? block.includes(marker) : marker.some((m) => block.includes(m));
}

const INIT_DATA_RE = /AF_initDataCallback\(\{key: '(ds:\d+)', hash: '[^']*', data:([\s\S]*?), sideChannel: \{\}\}\);<\/script>/g;

export function initDataBlocks(html: string): Map<string, unknown> {
  const blocks = new Map<string, unknown>();
  for (const match of html.matchAll(INIT_DATA_RE)) {
    try {
      blocks.set(match[1], JSON.parse(match[2]));
    } catch {
    }
  }
  return blocks;
}

export function at(value: unknown, ...path: number[]): unknown {
  let node = value;
  for (const index of path) {
    if (!Array.isArray(node)) return undefined;
    node = node[index];
  }
  return node;
}

export function* scriptJson(html: string, options: ScriptJsonOptions): Generator<unknown> {
  const re = options.sjsOnly ? SJS_SCRIPTS_RE : ALL_SCRIPTS_RE;
  for (const match of html.matchAll(re)) {
    if (options.marker !== undefined && !markedBy(match[1], options.marker)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(match[1]);
    } catch {
      continue;
    }
    yield parsed;
  }
}
