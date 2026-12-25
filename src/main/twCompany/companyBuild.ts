import { Worker } from 'node:worker_threads';
import type { Metadata } from './companySources';

const BUILD = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const { createInflateRaw, crc32 } = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { input, out, meta } = workerData;

function zipEntry() {
  const fd = fs.openSync(input, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const read = (offset, n) => {
      const b = Buffer.alloc(n);
      if (fs.readSync(fd, b, 0, n, offset) !== n) throw Error('Truncated ZIP');
      return b;
    };
    const head = read(0, 30);
    const tail = read(size - 22, 22);
    if (head.readUInt32LE() !== 0x04034b50 || tail.readUInt32LE() !== 0x06054b50 ||
        tail.readUInt16LE(10) !== 1 || head.readUInt16LE(8) !== 8 || (head.readUInt16LE(6) & 9)) throw Error('Invalid FIA ZIP');
    const start = 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    const end = start + head.readUInt32LE(18);
    const central = read(end, 46);
    if (central.readUInt32LE() !== 0x02014b50 || end !== tail.readUInt32LE(16) ||
        !/\.csv$/i.test(read(30, head.readUInt16LE(26)).toString())) throw Error('Missing FIA CSV');
    return { start, end: end - 1, size: head.readUInt32LE(22), crc: head.readUInt32LE(14) };
  } finally { fs.closeSync(fd); }
}

function pcc(db) {
  const list = JSON.parse(fs.readFileSync(input, 'utf8').replace(/^\uFEFF/, '')).Rvlmd_List;
  const date = /^(\d{4})(\d\d)(\d\d)/.exec(list?.Renewal_Date);
  if (!date || !Array.isArray(list.Rvlmd)) throw Error('Invalid PCC file');
  meta.date = date.slice(1).join('-');
  db.exec('CREATE TABLE banned(id TEXT, name TEXT, agency TEXT, case_no TEXT, start TEXT, end TEXT, reason TEXT)');
  const insert = db.prepare('INSERT INTO banned VALUES(?,?,?,?,?,?,?)');
  for (const r of list.Rvlmd) {
    if (!('Corporation_Number' in r)) throw Error('Missing supplier code');
    const id = String(r.Corporation_Number).trim();
    if (!/^\d{8}$/.test(id) || id === '00000000') continue;
    insert.run(id, ...[r.Corporation_Name, r.Announce_Agency_Name, r.Case_no, r.Effective_Date,
      r.Expire_Date, r.GPA101_Caluse].map(x => String(x ?? '')));
    meta.count++;
  }
  db.exec('CREATE INDEX supplier ON banned(id)');
}

async function registry(db) {
  db.exec('CREATE TABLE firms(id TEXT, name TEXT, key TEXT, address TEXT, capital TEXT, founded TEXT, suspended TEXT, invoice TEXT, industries TEXT)');
  const insert = db.prepare('INSERT INTO firms VALUES(?,?,?,?,?,?,?,?,?)');
  const entry = meta.source === 'active' ? zipEntry() : null;
  const source = fs.createReadStream(input, entry ? {start: entry.start, end: entry.end} : {});
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let bytes = 0, crc = 0, header, line = 0;
  function record(row) {
    line++;
    if (line === 1) {
      header = Object.fromEntries(row.map((x,i) => [x.trim(), i]));
      const fields = ['統一編號', '營業人名稱', '營業地址', '設立日期', '資本額', '使用統一發票', '名稱'];
      if (meta.source === 'suspended') fields.push('停業日期');
      if (!fields.every(x => x in header)) throw Error('Missing FIA fields');
      return;
    }
    if (line === 2) {
      const [,d,m,y] = /^(\d{1,2})-([A-Z]{3})-(\d\d)$/.exec(row[0].trim()) ?? [];
      const month = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ').indexOf(m) + 1;
      if (!month || !Number(d) || +d > 31) throw Error('Missing FIA date');
      meta.date = ['20'+y, String(month).padStart(2,'0'), d.padStart(2,'0')].join('-');
      return;
    }
    const get = k => (row[header[k]] ?? '').trim();
    const id = get('統一編號'), name = get('營業人名稱');
    if (!/^\d{8}$/.test(id) || !name || row.length !== Object.keys(header).length) throw Error('Invalid FIA record ' + line);
    const key = name.normalize('NFKC').replaceAll('臺','台').replace(/\s/gu,'').toUpperCase();
    insert.run(id, name, key, get('營業地址'), get('資本額'), get('設立日期'), get('停業日期'), get('使用統一發票'),
      ['名稱','名稱1','名稱2','名稱3'].map(get).filter(Boolean).join('\n'));
    meta.count++;
  }

  let row = [], cell = '', quoted = false, afterQuote = false;
  function feed(text) {
    for (const c of text) {
      if (quoted) {
        if (c === '"') { quoted = false; afterQuote = true; }
        else cell += c;
      } else if (c === '"' && (afterQuote || !cell)) {
        if (afterQuote) cell += c;
        quoted = true;
        afterQuote = false;
      } else {
        afterQuote = false;
        if (c === ',' || c === '\n') {
          row.push(cell);
          cell = '';
          if (c === '\n') {
            if (row.length > 1 || row[0]) record(row);
            row = [];
          }
        } else if (c !== '\r') cell += c;
      }
      if (cell.length > 65_536 || row.length > 64) throw Error('Oversized CSV record');
    }
  }
  await pipeline(source, ...(entry ? [createInflateRaw()] : []), async chunks => {
    for await (const chunk of chunks) {
      bytes += chunk.length;
      if (bytes > 850_000_000) throw Error('Oversized FIA file');
      if (entry) crc = crc32(chunk, crc);
      feed(decoder.decode(chunk, {stream:true}));
    }
  });
  feed(decoder.decode() + '\n');
  if (quoted || !meta.count || (entry && (crc !== entry.crc || bytes !== entry.size))) throw Error('Incomplete FIA file');
  db.exec('CREATE INDEX tax_id ON firms(id); CREATE INDEX names ON firms(key)');
}

async function build() {
  const db = new DatabaseSync(out);
  try {
    db.exec('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-8192; BEGIN; CREATE TABLE manifest(json TEXT)');
    if (meta.source === 'pcc') pcc(db);
    else await registry(db);
    db.prepare('INSERT INTO manifest VALUES(?)').run(JSON.stringify(meta));
    db.exec('COMMIT');
  } finally { db.close(); }
  parentPort.postMessage(meta);
}
build().catch(e => { throw e; });
`;

export async function runWorker<T>(source: string, workerData: unknown, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  const worker = new Worker(source, { eval: true, workerData });
  try {
    return await new Promise<T>((resolve, reject) => {
      const cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      const timer = setTimeout(() => reject(new Error('Company index timeout')), 6 * 60_000);
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', (code) => {
        signal.removeEventListener('abort', cancel);
        clearTimeout(timer);
        reject(new Error(`Company worker exited (${code})`));
      });
    });
  } finally {
    await worker.terminate();
  }
}

export function buildIndex(input: string, out: string, meta: Metadata, signal: AbortSignal): Promise<Metadata> {
  return runWorker(BUILD, { input, out, meta }, signal);
}
