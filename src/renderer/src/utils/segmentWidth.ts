const SEGMENT_PADDING = 20;
const CONTROL_FRAME = 12;
const WIDE_CHAR = 14;
const NARROW_CHAR = 7.5;

function textWidth(text: string): number {
  let width = 0;
  for (const char of text) width += (char.codePointAt(0) ?? 0) >= 0x2e80 ? WIDE_CHAR : NARROW_CHAR;
  return width;
}

export function segmentsMinWidth(labels: readonly string[]): number {
  return Math.ceil(CONTROL_FRAME + labels.reduce((sum, label) => sum + SEGMENT_PADDING + textWidth(label), 0));
}
