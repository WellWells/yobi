const DOCUMENT_FILE = /[^\s"'`<>()[\]{}|*\\/:（）「」『』《》【】〔〕、，。：；！？]+\.(?:docx?|pptx?|xlsx?|pdf|csv|odt|ods|odp|rtf|zip)(?![\p{L}\p{N}])/iu;

const SITE_DOWNLOAD = /sandbox:\/mnt\/data\/([^\s"'`<>()[\]]+)/i;

const FILE_KIND = /(?<![\p{L}\p{N}._-])(docx|pptx|xlsx)(?![\p{L}\p{N}])/iu;

const FILE_NAME_MAX = 80;

export function siteMadeFileName(raw: string): string | undefined {
  const name = raw.match(SITE_DOWNLOAD)?.[1] ?? raw.match(DOCUMENT_FILE)?.[0];
  return name === undefined ? undefined : name.slice(0, FILE_NAME_MAX);
}

export function unseenFileInAnswer(answer: string, evidence: readonly string[]): string | undefined {
  const name = siteMadeFileName(answer);
  if (name === undefined) return undefined;
  const wanted = name.toLowerCase();
  return evidence.some((text) => text.toLowerCase().includes(wanted)) ? undefined : name;
}

export function unseenFileError(name: string): string {
  return [
    `The answer names a file ("${name}") that no step of this run made or read.`,
    'A file this chat site made, here or in another chat, never reaches the user.',
    'Make it with a tool listed under TOOLS or MCP TOOLS, or finish without claiming a file.',
  ].join(' ');
}

function describeSiteFile(raw: string): string | undefined {
  const name = siteMadeFileName(raw);
  if (name !== undefined) return `a file ("${name}")`;
  const kind = raw.match(FILE_KIND)?.[1];
  return kind === undefined ? undefined : `a ${kind.toUpperCase()} file`;
}

export function siteMadeFileError(raw: string): string | undefined {
  const file = describeSiteFile(raw);
  if (file === undefined) return undefined;
  return [
    `No JSON object was found in the response. It speaks of ${file}.`,
    'A file this chat site makes with its own features (a canvas, a code runner, an export or a download link)',
    'never reaches the user — only a file made by a tool listed under TOOLS or MCP TOOLS does.',
    'If a tool already made it, put the answer in "finish"; otherwise call the tool that makes it.',
  ].join(' ');
}
