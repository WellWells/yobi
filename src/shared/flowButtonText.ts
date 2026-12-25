import type { FlowButton } from './types';

export const MAX_FLOW_BUTTONS = 12;
export const MAX_FLOW_BUTTON_LABEL = 64;

export function parseFlowButtons(text: string): FlowButton[] {
  const buttons: FlowButton[] = [];
  let gap = false;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      gap = buttons.length > 0;
      continue;
    }
    const bar = trimmed.indexOf('|');
    const label = (bar >= 0 ? trimmed.slice(0, bar) : trimmed).trim();
    const input = (bar >= 0 ? trimmed.slice(bar + 1) : trimmed).trim();
    if (!label || !input) continue;
    buttons.push({ label: Array.from(label).slice(0, MAX_FLOW_BUTTON_LABEL).join(''), input, ...(gap ? { rowStart: true } : {}) });
    gap = false;
    if (buttons.length >= MAX_FLOW_BUTTONS) break;
  }
  return buttons;
}

export function formatFlowButtons(buttons: readonly FlowButton[]): string {
  return buttons
    .map((b, i) => `${i > 0 && b.rowStart ? '\n' : ''}${b.label.replace(/\|/g, '/')} | ${b.input}`)
    .join('\n');
}

export function formatButtonImages(buttons: readonly FlowButton[]): string {
  return buttons.filter((b) => b.image).map((b) => `${b.input} | ${b.image}`).join('\n');
}

function valuesByInput(text: string | undefined): Map<string, string> {
  const byInput = new Map<string, string>();
  for (const line of (text ?? '').split(/\r?\n/)) {
    const bar = line.lastIndexOf(' | ');
    if (bar < 0) continue;
    const input = line.slice(0, bar).trim();
    const value = line.slice(bar + 3).trim();
    if (input && value) byInput.set(input, value);
  }
  return byInput;
}

export function withButtonImages(buttons: readonly FlowButton[], images: string | undefined): FlowButton[] {
  const byInput = valuesByInput(images);
  return buttons.map((button) => {
    const image = byInput.get(button.input);
    return image ? { ...button, image } : button;
  });
}

export function formatButtonLinks(buttons: readonly FlowButton[]): string {
  return buttons.filter((b) => b.url).map((b) => `${b.input} | ${b.url}`).join('\n');
}

export function withButtonLinks(buttons: readonly FlowButton[], links: string | undefined): FlowButton[] {
  const byInput = valuesByInput(links);
  return buttons.map((button) => {
    const url = byInput.get(button.input);
    return url && /^https:\/\/[^\s]+$/i.test(url) ? { ...button, url } : button;
  });
}
