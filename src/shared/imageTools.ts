export const IMAGE_FORMATS = ['jpg', 'png', 'webp', 'avif', 'jxl', 'qoi', 'wp2', 'gif', 'original', 'browserjpeg', 'browserpng'] as const;
export type ImageFormat = typeof IMAGE_FORMATS[number];
export const IMAGE_OPTIMIZATION_SKILL = 'image-optimization';
export interface ImageOptions {
  preset?: 'original' | 'optimized' | 'max';
  format?: ImageFormat;
  width?: number;
  height?: number;
  quality?: number;
  targetBytes?: number;
}

export type ImageCommand = { kind: 'help' | 'formats' | 'invalid' } | { kind: 'convert'; options: ImageOptions };

export function isImageFile(file: string): boolean {
  return /\.(?:jpe?g|jfif|png|webp|avif|gif|bmp|ico|svg|jxl|qoi|wp2)$/i.test(file);
}

export function imageTargetBytes(input: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)(kib|kb|mb|mib)$/i.exec(input);
  if (!match) return undefined;
  const factor = /i/i.test(match[2]) ? 1_024 : 1_000;
  const bytes = Math.floor(Number(match[1]) * factor ** (/^m/i.test(match[2]) ? 2 : 1));
  return bytes > 0 && bytes <= 40 * 1_024 * 1_024 ? bytes : undefined;
}

export function compressionOptions(raw: string): ImageOptions | null {
  if (raw === 'original' || raw === 'optimized' || raw === 'max') return { preset: raw };
  const targetBytes = imageTargetBytes(raw);
  return targetBytes ? { targetBytes } : null;
}

function formatOf(token: string): ImageFormat | undefined {
  if (['jpeg', 'mozjpeg'].includes(token)) return 'jpg';
  if (token === 'oxipng') return 'png';
  return IMAGE_FORMATS.find((format) => token === format);
}

export function parseImageCommand(text: string): ImageCommand | null {
  if (!/^\s*[\/／]/.test(text)) return null;
  const [head, ...args] = text.normalize('NFKC').trim().toLowerCase().replace(/×/g, 'x').split(/\s+/);
  const match = /^\/(image|compress|resize|convert)$/.exec(head);
  if (!match) return null;
  const action = match[1] === 'image' ? args.shift() : match[1];
  if (!action || action === 'help') return { kind: 'help' };
  if ((action === 'formats' && !args.length) || (action === 'compress' && args.join(' ') === 'formats')) return { kind: 'formats' };
  const invalid = { kind: 'invalid' } as const;
  if (!['compress', 'resize', 'convert'].includes(action)) return invalid;
  const options: ImageOptions = {};
  for (const token of args) {
    const format = formatOf(token);
    const size = /^(\d{1,5})(?:x(\d{1,5}))?$/.exec(token);
    const quality = /^q(\d{1,3})$/.exec(token);
    const target = imageTargetBytes(token);
    if (format && !options.format) options.format = format;
    else if (size && !options.width) {
      options.width = Number(size[1]);
      if (size[2]) options.height = Number(size[2]);
      if (![options.width, options.height ?? 1].every((n) => n >= 1 && n <= 16_384)) return invalid;
    } else if (quality && !options.quality && Number(quality[1]) >= 1 && Number(quality[1]) <= 100) {
      options.quality = Number(quality[1]);
    } else if (target && !options.targetBytes) options.targetBytes = target;
    else if (['max', 'optimized'].includes(token) && !options.preset) options.preset = token === 'max' ? 'max' : 'optimized';
    else return invalid;
  }
  if ((action === 'resize' && !options.width) || (action === 'convert' && !options.format)) return invalid;
  if (options.quality && (options.targetBytes || ['png', 'browserpng', 'gif', 'qoi'].includes(options.format ?? ''))) return invalid;
  if (action !== 'compress' && !options.format) options.format = 'original';
  if (action === 'compress') options.preset ??= 'optimized';
  return { kind: 'convert', options };
}
