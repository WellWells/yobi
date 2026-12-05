export const HIDDEN_SHELL_CHARACTER = /[\p{Cf}\p{Zl}\p{Zp}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u;

export function hiddenShellCharacter(text: string): string | null {
  const hidden = HIDDEN_SHELL_CHARACTER.exec(text);
  if (!hidden) return null;
  return `U+${(hidden[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}
