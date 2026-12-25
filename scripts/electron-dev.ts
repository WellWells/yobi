import './useProjectTmp.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { createServer } from 'vite';
import { currentDevAccount, devAccountMessage, devAccountProblem } from './devAccount.ts';
import { buildOutdated, DEV_BUNDLES, devBundle, viteBuild, type DevBundleSpec } from './devBuild.ts';
import { builtPages } from './devPages.ts';
import { appEnv } from './projectTmp.ts';

const electronBin = createRequire(import.meta.url)('electron') as string;

const ENTRY = 'out/main/entry.cjs';
const APP_FILES = ['out/main/index.js', 'out/preload/index.js'];

const RESTART_SENTINEL = 'node_modules/.yobi-dev-restart';

const WARM_UP_DELAY_MS = 5_000;

async function build(spec: DevBundleSpec): Promise<boolean> {
  const from = performance.now();
  const built = await viteBuild(spec);
  if (built) console.log(`built ${spec.name} in ${((performance.now() - from) / 1000).toFixed(1)} s`);
  return built;
}

const bundles = {
  main: devBundle(DEV_BUNDLES.main, build),
  preload: devBundle(DEV_BUNDLES.preload, build),
  pages: devBundle(DEV_BUNDLES.pages, build),
};
const windowPages = builtPages(DEV_BUNDLES.pages.outDir);

let electronProcess: ChildProcess | null = null;
let rendererUrl = '';
let launching: Promise<void> | null = null;

function warn(text: string): void {
  console.log(`\n\x1b[33m⚠  ${text}\x1b[0m`);
}

function debounce(fn: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
}

async function launchElectron(): Promise<void> {
  const failed = await buildOutdated(bundles);
  if (!APP_FILES.every((file) => fs.existsSync(file))) {
    warn('there is no App to start yet (error above). It starts as soon as it builds.');
    return;
  }
  if (failed.length > 0) warn(`did not build (error above), so the App starts on the last one that did: ${failed.join(', ')}`);
  if (!process.env.YOBI_DEVTOOLS) windowPages.show();

  electronProcess?.kill();
  electronProcess = spawn(electronBin, [ENTRY, ...process.argv.slice(2)], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: appEnv({ ELECTRON_RENDERER_URL: rendererUrl }),
  });
}

function launch(): Promise<void> {
  launching ??= launchElectron().finally(() => { launching = null; });
  return launching;
}

const notifyRestartNeeded = debounce(() => {
  warn('src/main or src/preload changed — Electron is NOT restarted automatically.');
  console.log('   Press \x1b[1mEnter\x1b[0m (or type "rs") to restart Electron now.\n');
}, 300);

async function followSources(): Promise<void> {
  if (!electronProcess) return launch();
  void windowPages.follow(bundles.pages);
  const outcomes = await Promise.all([bundles.main.ensure(), bundles.preload.ensure()]);
  if (outcomes.includes('built') && !launching) notifyRestartNeeded();
}

function watchFolder(dir: string, onChange: () => void): void {
  fs.watch(dir, { recursive: true }, debounce(onChange, 150))
    .on('error', (error) => console.error(`⚠  changes in ${dir} are no longer noticed:`, error));
}

function watchRestartSentinel(): void {
  const sentinel = path.resolve(RESTART_SENTINEL);
  fs.mkdirSync(path.dirname(sentinel), { recursive: true });
  fs.watchFile(sentinel, { interval: 500 }, (curr, prev) => {
    if (curr.mtimeMs === 0 || curr.mtimeMs === prev.mtimeMs) return;
    console.log('\x1b[36m↻ restarting Electron (restart sentinel)…\x1b[0m');
    void launch();
  });
}

function printHelp(): void {
  console.log(
    '\n\x1b[36m──── Yobi dev ───────────────────────────────\x1b[0m\n' +
      '  renderer edits          → the first reloads the window, later ones hot-reload\n' +
      '  src/main | src/preload  → manual restart\n' +
      '  \x1b[1mEnter\x1b[0m / \x1b[1mrs\x1b[0m  → restart Electron\n' +
      '  \x1b[1mq\x1b[0m         → quit\n' +
      `  touch ${RESTART_SENTINEL} → restart (for agents/scripts)\n` +
      '\x1b[36m─────────────────────────────────────────────\x1b[0m\n',
  );
}

async function main(): Promise<void> {
  const account = currentDevAccount();
  const problem = devAccountProblem(account);
  if (problem) {
    console.error(devAccountMessage(problem, account));
    process.exit(1);
  }

  const server = await createServer({ configFile: 'vite.renderer.config.mts', plugins: [windowPages.plugin] });
  await server.listen();
  server.printUrls();
  rendererUrl = server.resolvedUrls?.local[0] ?? 'http://localhost:5173';

  watchFolder('src', () => void followSources());
  watchFolder('language', () => windowPages.reload());
  await launch();
  watchRestartSentinel();
  printHelp();
  setTimeout(() => void server.environments.client.warmupRequest('/src/main.tsx'), WARM_UP_DELAY_MS);

  const shutdown = (): void => {
    electronProcess?.kill();
    void server.close();
    process.exit(0);
  };

  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    const cmd = line.trim().toLowerCase();
    if (cmd === '' || cmd === 'r' || cmd === 'rs') {
      console.log('\x1b[36m↻ restarting Electron…\x1b[0m');
      void launch();
    } else if (cmd === 'q' || cmd === 'quit' || cmd === 'exit') {
      shutdown();
    }
  });

  process.on('SIGINT', shutdown);
}

process.on('unhandledRejection', (error) => console.error(error));

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
