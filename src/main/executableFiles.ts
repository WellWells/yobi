import { extensionOf } from '../shared/attachmentFormats';

export const PROGRAM_EXTENSIONS: ReadonlySet<string> = new Set([
  'exe', 'dll', 'msi', 'msp', 'msix', 'msixbundle', 'appx', 'appxbundle', 'com', 'scr', 'pif',
  'cpl', 'sys', 'drv', 'ocx', 'efi', 'vbs', 'vbe', 'jse', 'wsf', 'wsh', 'hta', 'lnk', 'url',
  'reg', 'inf', 'scf', 'chm', 'msc', 'application', 'gadget', 'jar', 'apk', 'xapk', 'ipa', 'app',
  'dmg', 'pkg', 'deb', 'rpm', 'run',
  'iso', 'img', 'vhd', 'vhdx', 'vmdk',
  'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'cab', 'arj', 'lzh', 'ace',
]);

export const SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  'bat', 'cmd', 'ps1', 'psm1', 'js', 'sh', 'command',
]);

export const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set([
  'mp4', 'mov', 'mkv', 'avi', 'wmv', 'flv', 'webm', 'm4v', '3gp', 'mpg', 'mpeg',
]);

export function declaredExtension(fileName: string | undefined): string {
  const base = (fileName ?? '').replace(/[.\s]+$/, '').split(/[\\/]/).pop() ?? '';
  return base.includes('.') ? extensionOf(base) : '';
}

export function isRunnableName(fileName: string): boolean {
  const ext = declaredExtension(fileName);
  return PROGRAM_EXTENSIONS.has(ext) || SCRIPT_EXTENSIONS.has(ext);
}

export const PROGRAM_SNIFF_BYTES = 4_096;

export function looksLikeProgram(head: Uint8Array): boolean {
  const at = (offset: number, ...bytes: number[]) => bytes.every((b, i) => head[offset + i] === b);
  if (at(0, 0x4d, 0x5a)) return isPortableExecutable(head);
  return at(0, 0x7f, 0x45, 0x4c, 0x46)
    || at(0, 0xfe, 0xed, 0xfa, 0xce) || at(0, 0xfe, 0xed, 0xfa, 0xcf)
    || at(0, 0xce, 0xfa, 0xed, 0xfe) || at(0, 0xcf, 0xfa, 0xed, 0xfe)
    || at(0, 0xca, 0xfe, 0xba, 0xbe)
    || at(0, 0x52, 0x61, 0x72, 0x21, 0x1a, 0x07)
    || at(0, 0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c);
}

function isPortableExecutable(head: Uint8Array): boolean {
  if (head.length < 64) return true;
  const offset = (head[60] | (head[61] << 8) | (head[62] << 16)) + head[63] * 0x1_00_00_00;
  if (offset + 4 <= head.length) {
    return head[offset] === 0x50 && head[offset + 1] === 0x45 && head[offset + 2] === 0 && head[offset + 3] === 0;
  }
  return head.subarray(2, 64).some((b) => b < 0x09 || (b > 0x0d && b < 0x20) || b > 0x7e);
}
