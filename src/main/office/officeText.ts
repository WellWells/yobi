const AFTER_SEPARATOR = String.raw`(?:\\\\|[\\/])`;
const PATH_ENDS_HERE = String.raw`(?=$|[\s"'\x60<>|,;:)\]}]|\.(?:\s|$))`;

export function sandboxedText(text: string, roots: ReadonlyArray<{ dir: string; name: string }>, platform: NodeJS.Platform): string {
  let out = text;
  const sorted = [...roots].filter((root) => root.dir).sort((a, b) => b.dir.length - a.dir.length);
  for (const { dir, name } of sorted) {
    const trimmed = dir.replace(/[\\/]+$/, '');
    const forms = platform === 'win32' ? [trimmed, trimmed.replace(/\\/g, '/'), trimmed.replace(/\\/g, '\\\\')] : [trimmed];
    for (const form of [...new Set(forms)]) {
      const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`${escaped}(?:${AFTER_SEPARATOR}|${PATH_ENDS_HERE})`, platform === 'win32' ? 'gi' : 'g');
      out = out.replace(pattern, name === '.' ? '' : `${name}/`);
    }
  }
  return out;
}
