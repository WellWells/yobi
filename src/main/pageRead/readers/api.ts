import type { PageFailure, PageRead } from '../pageReader';
import { icloudShortcutReader } from './icloudShortcut';
import { msnReader } from './msn';
import { steamReader } from './steam';
import { telegramReader } from './telegram';

export interface PageApiFailure {
  failure: PageFailure;
  message: string;
}

export interface PageApiReader {
  answer?: 'html';
  address: (url: URL) => string | null;
  read: (answer: unknown, url: string) => PageRead | PageApiFailure | null;
  attachment?: {
    address: (answer: unknown) => string | null;
    read: (bytes: Uint8Array, answer: unknown, url: string) => PageRead | null;
  };
  more?: {
    addresses: (url: URL, locale: string) => readonly string[];
    usable: (body: string) => boolean;
    read: (answer: unknown, more: ReadonlyArray<string | null>, url: string, locale: string) => PageRead | null;
  };
}

export const PAGE_API_READERS: readonly PageApiReader[] = [icloudShortcutReader, msnReader, telegramReader, steamReader];

export function apiReaderFor(link: string): { reader: PageApiReader; address: string } | null {
  try {
    const url = new URL(link);
    for (const reader of PAGE_API_READERS) {
      const address = reader.address(url);
      if (address) return { reader, address };
    }
  } catch {
    return null;
  }
  return null;
}

function answerOf(reader: PageApiReader, body: string): unknown {
  return reader.answer === 'html' ? body : JSON.parse(body);
}

export function pageOfApiAnswer(reader: PageApiReader, body: string, url: string): PageRead | PageApiFailure | null {
  try {
    return reader.read(answerOf(reader, body), url);
  } catch {
    return null;
  }
}

export function attachmentAddress(reader: PageApiReader, body: string): string | null {
  try {
    return reader.attachment?.address(answerOf(reader, body)) ?? null;
  } catch {
    return null;
  }
}

export function pageOfAttachment(reader: PageApiReader, body: string, bytes: Uint8Array, url: string): PageRead | null {
  try {
    return reader.attachment?.read(bytes, answerOf(reader, body), url) ?? null;
  } catch {
    return null;
  }
}

export function moreAddresses(reader: PageApiReader, url: string, locale: string): readonly string[] {
  try {
    return reader.more?.addresses(new URL(url), locale) ?? [];
  } catch {
    return [];
  }
}

export function isUsableMore(reader: PageApiReader, body: string): boolean {
  try {
    return reader.more?.usable(body) ?? false;
  } catch {
    return false;
  }
}

export function pageOfMoreAnswers(reader: PageApiReader, body: string, more: ReadonlyArray<string | null>, url: string, locale: string): PageRead | null {
  try {
    return reader.more?.read(answerOf(reader, body), more, url, locale) ?? null;
  } catch {
    return null;
  }
}

export function isApiFailure(read: PageRead | PageApiFailure): read is PageApiFailure {
  return 'failure' in read;
}
