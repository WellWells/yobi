import * as net from 'node:net';
import { dropTrackingParams } from '../../shared/trackingParams';

export interface ArchivedCopy {
  timestamp: string;
  original: string;
}

const INDEX = 'https://web.archive.org/cdx/search/cdx';

export type ArchivedCopyChoice = 'newest' | 'first';
const LIMIT: Record<ArchivedCopyChoice, string> = { newest: '-1', first: '1' };
const TIMESTAMP = /^\d{14}$/;
const LOCAL_SUFFIX = /\.(?:local|localhost|lan|home|internal|intranet|corp|private|test|invalid|example|home\.arpa)\.?$/i;

export function archiveLookupAddress(url: string, choice: ArchivedCopyChoice = 'newest'): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host.includes('.') || net.isIP(host) || LOCAL_SUFFIX.test(host)) return null;
  u.hash = '';
  dropTrackingParams(u);
  return `${INDEX}?url=${encodeURIComponent(u.href)}&filter=statuscode:200&fl=timestamp,original&output=json&limit=${LIMIT[choice]}`;
}

export function archivedCopyOf(answer: string): ArchivedCopy | null {
  let rows: unknown;
  try {
    rows = JSON.parse(answer);
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const [header, row] = rows as unknown[];
  if (!Array.isArray(header) || !Array.isArray(row)) return null;
  const timestamp: unknown = row[header.indexOf('timestamp')];
  const original: unknown = row[header.indexOf('original')];
  if (typeof timestamp !== 'string' || !TIMESTAMP.test(timestamp)) return null;
  if (typeof original !== 'string' || !/^https?:\/\//i.test(original)) return null;
  return { timestamp, original };
}

export function rawSnapshotAddress(copy: ArchivedCopy): string {
  return `https://web.archive.org/web/${copy.timestamp}id_/${copy.original}`;
}

export function snapshotAddress(copy: ArchivedCopy): string {
  return `https://web.archive.org/web/${copy.timestamp}/${copy.original}`;
}

export function snapshotDay(copy: ArchivedCopy): string {
  const { timestamp } = copy;
  return `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`;
}
