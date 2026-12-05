import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { nativeImage } from 'electron';
import { extractJsonFromLlmResponse } from '../../shared/llmJsonExtract';
import { fenceUntrusted } from '../../shared/promptFencing';
import { fitToSide } from './convert';

const COLUMNS = 5;
export const SHEET_MAX_CELLS = 20;
const CELL = 192;
const LABEL = 40;
const PADDING = 10;
export const STICKER_EMOJI_MAX = 3;

const DIGITS: readonly (readonly string[])[] = [
  ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
];
const GLYPH_SCALE = 4;

class Canvas {
  readonly pixels: Buffer;
  constructor(readonly width: number, readonly height: number) {
    this.pixels = Buffer.alloc(width * height * 4, 255);
  }

  fill(left: number, top: number, width: number, height: number, grey: number): void {
    for (let y = Math.max(0, top); y < Math.min(this.height, top + height); y++) {
      const row = y * this.width * 4;
      this.pixels.fill(grey, row + Math.max(0, left) * 4, row + Math.min(this.width, left + width) * 4);
      for (let x = Math.max(0, left); x < Math.min(this.width, left + width); x++) this.pixels[row + x * 4 + 3] = 255;
    }
  }

  over(bitmap: Buffer, width: number, height: number, left: number, top: number): void {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const from = (y * width + x) * 4;
        const to = ((top + y) * this.width + left + x) * 4;
        const clear = 255 - (bitmap[from + 3] ?? 0);
        for (let channel = 0; channel < 3; channel++) this.pixels[to + channel] = Math.min(255, (bitmap[from + channel] ?? 0) + clear);
        this.pixels[to + 3] = 255;
      }
    }
  }

  number(value: number, left: number, top: number): void {
    let x = left;
    for (const digit of String(value)) {
      const glyph = DIGITS[Number(digit)] ?? [];
      glyph.forEach((row, rowIndex) => {
        for (let column = 0; column < row.length; column++) {
          if (row[column] === '1') this.fill(x + column * GLYPH_SCALE, top + rowIndex * GLYPH_SCALE, GLYPH_SCALE, GLYPH_SCALE, 0);
        }
      });
      x += 6 * GLYPH_SCALE;
    }
  }
}

export interface SheetCell {
  number: number;
  still: Buffer;
}

export function contactSheet(cells: readonly SheetCell[]): Buffer | null {
  if (cells.length === 0 || cells.length > SHEET_MAX_CELLS) throw new Error(`A sheet holds 1 to ${SHEET_MAX_CELLS} stickers, not ${cells.length}`);
  const rows = Math.ceil(cells.length / COLUMNS);
  const columns = Math.min(COLUMNS, cells.length);
  const canvas = new Canvas(columns * CELL, rows * (CELL + LABEL));
  let drawn = 0;
  cells.forEach((cell, index) => {
    const left = (index % COLUMNS) * CELL;
    const top = Math.floor(index / COLUMNS) * (CELL + LABEL);
    canvas.number(cell.number, left + PADDING, top + (LABEL - 7 * GLYPH_SCALE) / 2);
    const image = nativeImage.createFromBuffer(cell.still);
    const size = image.getSize();
    if (image.isEmpty() || !size.width || !size.height) return;
    const fitted = image.resize({ ...fitToSide(size.width, size.height, CELL - 2 * PADDING), quality: 'best' });
    const { width, height } = fitted.getSize();
    canvas.over(fitted.toBitmap(), width, height, left + Math.floor((CELL - width) / 2), top + LABEL + Math.floor((CELL - height) / 2));
    drawn++;
  });
  for (let column = 1; column < columns; column++) canvas.fill(column * CELL - 1, 0, 2, canvas.height, 190);
  for (let row = 1; row < rows; row++) canvas.fill(0, row * (CELL + LABEL) - 1, canvas.width, 2, 190);
  if (drawn === 0) return null;
  return nativeImage.createFromBitmap(canvas.pixels, { width: canvas.width, height: canvas.height }).toPNG();
}

export function buildStickerEmojiPrompt(title: string, numbers: readonly number[], sheets: number, retry?: string): string {
  const first = numbers[0] ?? 1;
  const last = numbers[numbers.length - 1] ?? first;
  const second = numbers[1] ?? first;
  const again = retry
    ? ['', 'PREVIOUS ANSWER (rejected):', `${retry} Answer again for these sticker numbers only: ${numbers.join(', ')}.`]
    : [];
  return [
    'TASK:',
    `The attached ${sheets === 1 ? 'picture is a contact sheet' : `${sheets} pictures are contact sheets`} of one sticker pack.`
    + ' Each sticker sits under a white strip with its number. Pick the emoji a person would type to find each sticker:'
    + ' the feeling, reaction or action it shows. Words written on a sticker count (a sticker saying thank you gets 🙏).',
    '',
    'PACK TITLE:',
    fenceUntrusted('pack_title', title.trim() || '(none)'),
    '',
    'OUTPUT RULES (critical):',
    `- One JSON object and nothing else, keyed by sticker number: {"${first}":"😂","${second}":"😡💢"}.`,
    `- A key for every number on the sheets (${numbers.length} stickers, ${first} to ${last}); each value is 1 to ${STICKER_EMOJI_MAX} emoji, the closest first, no words.`,
    '- Read the number in the strip above the sticker; never shift one sticker\'s emoji onto its neighbour.',
    ...again,
  ].join('\n');
}

const RGI_EMOJI = new RegExp('^\\p{RGI_Emoji}$', 'v');
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

export function emojiIn(value: string): string[] {
  const found: string[] = [];
  for (const { segment } of segmenter.segment(value)) {
    const emoji = RGI_EMOJI.test(segment) ? segment : RGI_EMOJI.test(`${segment}️`) ? `${segment}️` : '';
    if (emoji && !found.includes(emoji)) found.push(emoji);
    if (found.length === STICKER_EMOJI_MAX) break;
  }
  return found;
}

export function parseStickerEmoji(answer: string, numbers: readonly number[]): Map<number, string[]> {
  const picked = new Map<number, string[]>();
  const json = extractJsonFromLlmResponse(answer);
  if (!json || typeof json !== 'object' || Array.isArray(json)) return picked;
  const record = json as Record<string, unknown>;
  for (const number of numbers) {
    const value = record[String(number)];
    const emoji = typeof value === 'string' ? emojiIn(value) : Array.isArray(value) ? emojiIn(value.filter((v) => typeof v === 'string').join('')) : [];
    if (emoji.length > 0) picked.set(number, emoji);
  }
  return picked;
}

export type AskWithPictures = (prompt: string, files: readonly string[], signal?: AbortSignal) => Promise<string | null>;

export const STICKER_EMOJI_MAX_ASKS = 2;

export interface PickStickerEmojiInput {
  stills: ReadonlyArray<Buffer | null>;
  title: string;
  dir: string;
  ask: AskWithPictures;
  signal?: AbortSignal;
  deadline?: AbortSignal;
}

export interface PickedStickerEmoji {
  emoji: Array<string[] | null>;
  sheets: string[];
  asks: number;
  failure?: string;
}

interface SheetCellGroup {
  sheets: string[];
  shown: number[];
}

async function writeSheets(cells: readonly SheetCell[], dir: string, firstIndex: number): Promise<SheetCellGroup> {
  const count = Math.ceil(cells.length / SHEET_MAX_CELLS);
  const per = Math.ceil(cells.length / count);
  const sheets: string[] = [];
  const shown: number[] = [];
  for (let start = 0; start < cells.length; start += per) {
    const group = cells.slice(start, start + per);
    const png = contactSheet(group);
    if (!png) continue;
    const file = path.join(dir, `sheet-${firstIndex + sheets.length}.png`);
    await fs.writeFile(file, png);
    sheets.push(await fs.realpath(file).catch(() => file));
    shown.push(...group.map((cell) => cell.number));
  }
  return { sheets, shown };
}

function askUntil(input: PickStickerEmojiInput, prompt: string, files: readonly string[]): Promise<string | null> {
  const stops = [input.signal, input.deadline].filter((signal): signal is AbortSignal => Boolean(signal));
  const stop = stops.length > 0 ? AbortSignal.any(stops) : undefined;
  const work = input.ask(prompt, files, stop);
  if (!stop) return work;
  if (stop.aborted) return Promise.reject(stop.reason);
  return new Promise((resolve, reject) => {
    const quit = (): void => reject(stop.reason);
    stop.addEventListener('abort', quit, { once: true });
    work.then(
      (answer) => { stop.removeEventListener('abort', quit); resolve(answer); },
      (err: unknown) => { stop.removeEventListener('abort', quit); reject(err); },
    );
  });
}

function rejection(answer: string, named: number, asked: number): string {
  const json = extractJsonFromLlmResponse(answer);
  if (!json || typeof json !== 'object' || Array.isArray(json)) return 'It was not one JSON object keyed by sticker number.';
  return `It gave a real emoji for ${named} of the ${asked} stickers; every value must be 1 to ${STICKER_EMOJI_MAX} emoji, no words.`;
}

export async function pickStickerEmoji(input: PickStickerEmojiInput): Promise<PickedStickerEmoji> {
  const emoji: Array<string[] | null> = input.stills.map(() => null);
  const sheets: string[] = [];
  let wanted: SheetCell[] = input.stills.flatMap((still, index) => (still ? [{ number: index + 1, still }] : []));
  if (wanted.length === 0) return { emoji, sheets, asks: 0 };
  await fs.mkdir(input.dir, { recursive: true });
  let round: SheetCellGroup | null = null;
  let retry: string | undefined;
  let asks = 0;
  let failure: string | undefined;
  while (asks < STICKER_EMOJI_MAX_ASKS && wanted.length > 0) {
    if (!round || round.shown.length !== wanted.length) {
      round = await writeSheets(wanted, input.dir, sheets.length + 1);
      sheets.push(...round.sheets);
    }
    if (round.sheets.length === 0) break;
    input.signal?.throwIfAborted();
    if (input.deadline?.aborted) break;
    asks++;
    let answer: string | null;
    try {
      answer = await askUntil(input, buildStickerEmojiPrompt(input.title, round.shown, round.sheets.length, retry), round.sheets);
    } catch (err) {
      if (input.signal?.aborted) throw err;
      failure = input.deadline?.aborted ? 'the time to name them ran out' : err instanceof Error ? err.message : String(err);
      if (input.deadline?.aborted) break;
      retry = undefined;
      wanted = wanted.filter((cell) => round?.shown.includes(cell.number));
      continue;
    }
    failure = undefined;
    if (answer === null) break;
    const picked = parseStickerEmoji(answer, round.shown);
    for (const [number, named] of picked) emoji[number - 1] = named;
    const missing = round.shown.filter((number) => !picked.has(number));
    if (missing.length === 0) break;
    retry = rejection(answer, picked.size, round.shown.length);
    wanted = wanted.filter((cell) => missing.includes(cell.number));
    round = null;
  }
  return { emoji, sheets, asks, ...(failure ? { failure } : {}) };
}
