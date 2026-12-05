import type { TurnMeta, TurnShell } from './conversationDoc';

const BANG = '!';

export function shellBangCommand(text: string): string | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith(BANG)) return null;
  return trimmed.slice(BANG.length).trim();
}

function fenceFor(...texts: string[]): string {
  const longest = Math.max(0, ...texts.flatMap((text) => (text.match(/`+/g) ?? []).map((run) => run.length)));
  return '`'.repeat(Math.max(3, longest + 1));
}

export function shellTurnPrompt(command: string, output: string): string {
  const line = `${BANG} ${command.trim()}`;
  if (!output) return line;
  const fence = fenceFor(command, output);
  return `${line}\n\n${fence}\n${output}\n${fence}`;
}

export function parseShellTurnPrompt(prompt: string): { command: string; output: string } | null {
  const text = prompt.replace(/\r\n/g, '\n').trim();
  if (!text.startsWith(BANG)) return null;
  const lines = text.split('\n');
  const fence = lines[lines.length - 1];
  const open = /^`{3,}$/.test(fence) ? lines.indexOf(fence) : -1;
  if (open > 0 && open < lines.length - 1) {
    return {
      command: lines.slice(0, open).join('\n').slice(BANG.length).trim(),
      output: lines.slice(open + 1, -1).join('\n'),
    };
  }
  return { command: text.slice(BANG.length).trim(), output: '' };
}

export function readTurnShell(meta: TurnMeta | undefined): TurnShell | null {
  const raw: unknown = meta?.sh;
  if (!raw || typeof raw !== 'object') return null;
  const { s, w, to, x, k } = raw as Record<string, unknown>;
  if (typeof s !== 'string' || !s.trim() || typeof w !== 'string') return null;
  return {
    s,
    w,
    ...(typeof to === 'string' && to ? { to } : {}),
    ...(typeof x === 'number' && Number.isInteger(x) ? { x } : {}),
    ...(k === 1 ? { k: 1 as const } : {}),
  };
}

export function lastShellFolder(turns: readonly { meta: TurnMeta }[]): string | null {
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const shell = readTurnShell(turns[index].meta);
    if (shell) return shell.to ?? shell.w;
  }
  return null;
}
