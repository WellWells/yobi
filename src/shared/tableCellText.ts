const CJK_LABEL = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

export function labelledCell(header: string, value: string): string {
  if (!value) return '';
  if (!header) return value;
  return CJK_LABEL.test(header) ? `${header}：${value}` : `${header}: ${value}`;
}
