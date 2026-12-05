import { defineConfig, type Plugin, type Rolldown } from 'vite';
import { builtinModules, createRequire } from 'node:module';
import { dirname, resolve, join } from 'node:path';
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';

function copyLanguageFilesPlugin(): Plugin {
  const copyJsonFiles = (src: string, dest: string): void => {
    mkdirSync(dest, { recursive: true });
    for (const file of readdirSync(src)) {
      if (file.endsWith('.json')) {
        copyFileSync(join(src, file), join(dest, file));
      }
    }
  };
  return {
    name: 'copy-language-files',
    closeBundle() {
      copyJsonFiles(resolve(import.meta.dirname, 'language'), resolve(import.meta.dirname, 'out/language'));
      copyJsonFiles(resolve(import.meta.dirname, 'language/community'), resolve(import.meta.dirname, 'out/language/community'));
    },
  };
}

function copyEntryStubPlugin(): Plugin {
  let outDir = resolve(import.meta.dirname, 'out/main');
  return {
    name: 'copy-main-entry-stub',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      mkdirSync(outDir, { recursive: true });
      copyFileSync(resolve(import.meta.dirname, 'src/main/entry.cjs'), join(outDir, 'entry.cjs'));
    },
  };
}

const CHEERIO_LOAD_ONLY = join(
  dirname(createRequire(import.meta.url).resolve('cheerio/package.json')),
  'dist/esm/load-parse.js',
);

export const BUNDLED_BUILTIN_NAMES = ['punycode'];

const EXTERNAL_BUILTINS = builtinModules.filter((m) => !BUNDLED_BUILTIN_NAMES.includes(m));

const EXTERNALIZED = [
  'electron',
  'better-sqlite3-multiple-ciphers',
  'koffi',
  ...EXTERNAL_BUILTINS,
  ...builtinModules.map((m) => `node:${m}`),
];

const KNOWN_DEPENDENCY_WARNINGS = [
  { code: 'EMPTY_IMPORT_META', pkg: 'unpdf' },
] as const;

export function onBuildLog(level: Rolldown.LogLevel, log: Rolldown.RolldownLog, defaultHandler: Rolldown.LogOrStringHandler): void {
  const id = log.id?.replace(/\\/g, '/') ?? '';
  const known = level === 'warn' && KNOWN_DEPENDENCY_WARNINGS.some((w) => w.code === log.code && id.includes(`/node_modules/${w.pkg}/`));
  if (!known) defaultHandler(level, log);
}

export default defineConfig({
  plugins: [copyLanguageFilesPlugin(), copyEntryStubPlugin()],
  assetsInclude: ['**/*.wasm'],
  resolve: {
    conditions: ['node'],
    alias: [{ find: /^cheerio$/, replacement: CHEERIO_LOAD_ONLY }],
  },
  ssr: {
    external: EXTERNALIZED,
    noExternal: true,
  },
  build: {
    outDir: 'out/main',
    emptyOutDir: true,
    sourcemap: 'hidden',
    ssr: resolve(import.meta.dirname, 'src/main/index.ts'),
    rollupOptions: {
      onLog: onBuildLog,
      output: {
        format: 'cjs',
        entryFileNames: '[name].js',
        chunkFileNames: '[name]-[hash].js',
      },
    },
  },
});
