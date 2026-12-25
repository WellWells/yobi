import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export const INSTALLED_PACKAGES = 'node_modules/.package-lock.json';

export const STAMP_FILE = '.built-from';

export interface DevBundleSpec {
  name: string;
  config: string;
  outDir: string;
  sources: readonly string[];
}

export const DEV_BUNDLES = {
  main: {
    name: 'main',
    config: 'vite.main.config.mts',
    outDir: 'out/main',
    sources: ['src/main', 'src/shared', 'package.json', 'vite.main.config.mts', INSTALLED_PACKAGES],
  },
  preload: {
    name: 'preload',
    config: 'vite.preload.config.mts',
    outDir: 'out/preload',
    sources: ['src/preload', 'src/shared', 'vite.preload.config.mts', INSTALLED_PACKAGES],
  },
  pages: {
    name: 'pages',
    config: 'vite.renderer.config.mts',
    outDir: 'out/renderer',
    sources: ['src/renderer', 'src/preload', 'src/shared', 'vite.renderer.config.mts', INSTALLED_PACKAGES],
  },
} as const satisfies Record<string, DevBundleSpec>;

export type BuildOutcome = 'current' | 'built' | 'failed';

export interface DevBundle {
  ensure(): Promise<BuildOutcome>;
}

function fingerprint(sources: readonly string[]): string {
  const files: string[] = [];
  const add = (file: string): void => {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (stat) files.push(`${file}|${stat.size}|${stat.mtimeMs}`);
  };
  for (const source of sources) {
    if (!fs.statSync(source, { throwIfNoEntry: false })?.isDirectory()) {
      add(source);
      continue;
    }
    for (const entry of fs.readdirSync(source, { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && !entry.name.endsWith('.md')) add(path.join(entry.parentPath, entry.name));
    }
  }
  return createHash('sha1').update(files.sort().join('\n')).digest('hex');
}

export function viteBuild({ config, outDir }: DevBundleSpec): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'build', '-c', config, '--outDir', path.resolve(outDir), '--logLevel', 'error'],
      { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, NODE_ENV: 'production' } },
    );
    const stop = (): void => { child.kill(); };
    process.once('exit', stop);
    child.once('error', () => resolve(false));
    child.once('close', (code) => {
      process.off('exit', stop);
      resolve(code === 0);
    });
  });
}

export function devBundle(spec: DevBundleSpec, build: (spec: DevBundleSpec) => Promise<boolean>): DevBundle {
  const stamp = path.join(spec.outDir, STAMP_FILE);
  let building: Promise<BuildOutcome> | null = null;

  async function catchUp(): Promise<BuildOutcome> {
    for (let outcome: BuildOutcome = 'current'; ; outcome = 'built') {
      const sources = fingerprint(spec.sources);
      if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === sources) return outcome;
      if (!await build(spec)) return 'failed';
      fs.writeFileSync(stamp, sources);
    }
  }

  return { ensure: () => (building ??= catchUp().finally(() => { building = null; })) };
}

export async function buildOutdated(bundles: Readonly<Record<string, DevBundle>>): Promise<string[]> {
  const names = Object.keys(bundles);
  for (;;) {
    const outcomes = await Promise.all(names.map((name) => bundles[name].ensure()));
    const failed = names.filter((_, i) => outcomes[i] === 'failed');
    if (failed.length > 0 || !outcomes.includes('built')) return failed;
  }
}
