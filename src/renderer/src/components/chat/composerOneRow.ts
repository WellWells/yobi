import { useLayoutEffect, useState, type RefObject } from 'react';

export const ROW_PADDING = 10;
export const ROW_GAP = 8;
export const ADD_BUTTON_SIZE = 30;
export const HANDHELD_ADD_BUTTON_SIZE = 36;
export const MIN_FIELD_WIDTH = 180;
const CARET_ROOM = 4;
const MAX_ONE_ROW_LETTERS = 300;

export function fitsOneRow(text: string, room: number, widthOf: (text: string) => number): boolean {
  if (room < MIN_FIELD_WIDTH || text.length > MAX_ONE_ROW_LETTERS || /[\n\t]/.test(text)) return false;
  return widthOf(text) + CARET_ROOM <= room;
}

let canvas: CanvasRenderingContext2D | null = null;

function widthIn(field: HTMLTextAreaElement): (text: string) => number {
  return (text) => {
    canvas ??= document.createElement('canvas').getContext('2d');
    if (!canvas) return 0;
    const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(field);
    canvas.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
    return canvas.measureText(text).width;
  };
}

function measure(row: HTMLElement, was: boolean): boolean {
  const [fieldBox, start, end] = Array.from(row.children) as HTMLElement[];
  const field = fieldBox?.querySelector('textarea');
  if (!field) return true;
  if (!was && field.value) return false;
  const room = row.clientWidth - ROW_PADDING * 2 - ROW_GAP * 2 - start.offsetWidth - end.offsetWidth;
  return fitsOneRow(field.value || field.placeholder, room, widthIn(field));
}

export function useOneRow(row: RefObject<HTMLElement | null>, on: boolean): boolean {
  const [oneRow, setOneRow] = useState(true);
  useLayoutEffect(() => {
    const element = row.current;
    if (on && element) setOneRow((was) => measure(element, was));
  });
  useLayoutEffect(() => {
    const element = row.current;
    if (!on || !element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setOneRow((was) => measure(element, was)));
    for (const part of [element, element.children[1], element.children[2]]) observer.observe(part);
    return () => observer.disconnect();
  }, [on, row]);
  return oneRow;
}
