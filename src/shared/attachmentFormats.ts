import { PROVIDER_ATTACHMENT_POLICIES } from './types';
import type { Provider } from './types';

const UPLOADABLE_MIMES = new Set([
  'application/pdf',
  'application/rtf',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
]);

export const UPLOADABLE_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'webp', 'heic', 'heif', 'bmp', 'tif', 'tiff',
  'pdf', 'rtf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp',
]);

const TEXT_MIMES = new Set([
  'application/json',
  'application/ld+json',
  'application/xml',
  'application/xhtml+xml',
  'application/yaml',
  'application/x-yaml',
  'application/toml',
  'application/javascript',
  'application/x-javascript',
  'application/typescript',
  'application/sql',
  'application/x-sh',
  'application/x-httpd-php',
  'image/svg+xml',
]);

export const TEXT_EXTENSIONS = new Set([
  'txt', 'text', 'md', 'markdown', 'rst', 'adoc',
  'csv', 'tsv', 'json', 'jsonl', 'ndjson', 'xml', 'yaml', 'yml', 'toml',
  'ini', 'cfg', 'conf', 'env', 'properties', 'log', 'sql', 'diff', 'patch',
  'html', 'htm', 'css', 'scss', 'sass', 'less', 'svg',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx',
  'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts', 'swift', 'dart', 'scala', 'clj', 'ex', 'exs',
  'c', 'h', 'cpp', 'cxx', 'cc', 'hpp', 'hxx', 'cs', 'm', 'mm',
  'php', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'bat', 'cmd',
  'lua', 'pl', 'pm', 'r', 'jl', 'hs', 'elm', 'nim', 'zig',
  'vue', 'svelte', 'astro', 'graphql', 'gql', 'proto', 'tf', 'tfvars',
  'gitignore', 'gitattributes', 'editorconfig', 'dockerfile', 'makefile', 'gradle',
]);

export function extensionOf(fileName: string | undefined): string {
  if (!fileName) return '';
  const base = fileName.trim().toLowerCase().replace(/\\/g, '/').split('/').pop() ?? '';
  if (!base) return '';
  const dot = base.lastIndexOf('.');
  if (dot === 0) return base.slice(1);
  if (dot < 0) return base;
  return base.slice(dot + 1);
}

export const RECORDING_EXTENSIONS: ReadonlySet<string> = new Set([
  'aac', 'amr', 'flac', 'm4a', 'mp3', 'oga', 'ogg', 'opus', 'wav', 'wma',
]);

export function isRecordingFile(fileName: string | undefined): boolean {
  return /\.[^./\\]+$/.test(fileName?.trim() ?? '') && RECORDING_EXTENSIONS.has(extensionOf(fileName));
}

export function normalizeMime(mimeType: string | undefined): string {
  return (mimeType ?? '').trim().toLowerCase().split(';', 1)[0]?.trim() ?? '';
}

export function isTextLike(mimeType: string | undefined, fileName: string | undefined): boolean {
  if (TEXT_EXTENSIONS.has(extensionOf(fileName))) return true;
  const mime = normalizeMime(mimeType);
  if (!mime) return false;
  if (mime.startsWith('text/')) return true;
  return TEXT_MIMES.has(mime);
}

export function isUploadable(mimeType: string | undefined, fileName: string | undefined): boolean {
  const mime = normalizeMime(mimeType);
  if (mime.startsWith('image/')) return true;
  if (UPLOADABLE_MIMES.has(mime)) return true;
  return UPLOADABLE_EXTENSIONS.has(extensionOf(fileName));
}

const BYOK_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const BYOK_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const;

export function isByokImageFile(mimeType: string | undefined, fileName: string | undefined): boolean {
  if (BYOK_IMAGE_MIMES.has(normalizeMime(mimeType))) return true;
  return (BYOK_IMAGE_EXTENSIONS as readonly string[]).includes(extensionOf(fileName));
}

export const BYOK_IMAGE_ACCEPT = [
  ...BYOK_IMAGE_MIMES,
  ...BYOK_IMAGE_EXTENSIONS.map((ext) => `.${ext}`),
].join(',');

export const ATTACHMENT_ACCEPT = [
  'image/*',
  'text/plain',
  ...[...UPLOADABLE_EXTENSIONS].sort().map((ext) => `.${ext}`),
].join(',');

const SOURCE_FILE_ATTACHMENT_ACCEPT = [
  ATTACHMENT_ACCEPT,
  ...[...TEXT_EXTENSIONS].sort().map((ext) => `.${ext}`),
].join(',');

const SOURCE_FILE_PROVIDERS: ReadonlySet<Provider> = new Set(['chatgpt', 'claude', 'deepseek']);

const GEMINI_ATTACHMENT_ACCEPT = [
  ATTACHMENT_ACCEPT,
  ...[...RECORDING_EXTENSIONS].map((ext) => `.${ext}`),
].join(',');

function composerAccept(provider: Provider): string {
  if (provider === 'gemini') return GEMINI_ATTACHMENT_ACCEPT;
  return SOURCE_FILE_PROVIDERS.has(provider) ? SOURCE_FILE_ATTACHMENT_ACCEPT : ATTACHMENT_ACCEPT;
}

export function attachmentAcceptFor(provider: Provider): string {
  const accept = composerAccept(provider);
  const refused = PROVIDER_ATTACHMENT_POLICIES[provider].refusedExtensions;
  if (!refused?.length) return accept;
  return accept.split(',').filter((entry) => !refused.includes(entry.replace(/^\./, ''))).join(',');
}

export type AttachmentRefusal =
  | { kind: 'tooLarge'; maxBytes: number }
  | { kind: 'format'; extension: string };

export function attachmentRefusalFor(provider: Provider, fileName: string, size: number): AttachmentRefusal | null {
  const policy = PROVIDER_ATTACHMENT_POLICIES[provider];
  const extension = extensionOf(fileName);
  if (extension && policy.refusedExtensions?.includes(extension)) return { kind: 'format', extension };
  if (policy.maxFileBytes !== undefined && size > policy.maxFileBytes) {
    return { kind: 'tooLarge', maxBytes: policy.maxFileBytes };
  }
  return null;
}

export function megabytesLabel(bytes: number): string {
  return String(Math.floor(bytes / (1024 * 1024)));
}
