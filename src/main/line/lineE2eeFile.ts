import { createDecipheriv, createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

const INFO = Buffer.from('FileEncryption');

export const FILE_MAC_CHUNK = 128 << 10;
export const FILE_MAC_LEN = 32;

interface FileKeys {
  encKey: Buffer;
  macKey: Buffer;
  iv: Buffer;
}

function deriveKeys(km: Buffer): FileKeys {
  const d = Buffer.from(hkdfSync('sha256', km, Buffer.alloc(0), INFO, 76));
  const iv = Buffer.alloc(16);
  d.subarray(64, 76).copy(iv);
  return { encKey: d.subarray(0, 32), macKey: d.subarray(32, 64), iv };
}

export function chunkHashes(b: Buffer): Buffer {
  const out: Buffer[] = [];
  for (let at = 0; at < b.length; at += FILE_MAC_CHUNK) {
    out.push(createHash('sha256').update(b.subarray(at, at + FILE_MAC_CHUNK)).digest());
  }
  return Buffer.concat(out);
}

function tagMatches(macKey: Buffer, covered: Buffer, tag: Buffer): boolean {
  const mac = createHmac('sha256', macKey).update(covered).digest();
  return mac.length === tag.length && timingSafeEqual(mac, tag);
}

export function decryptE2EEFile(keyMaterialB64: string, blob: Buffer): Buffer {
  if (blob.length < FILE_MAC_LEN) throw new Error('e2ee file: MAC mismatch');
  const { encKey, macKey, iv } = deriveKeys(Buffer.from(keyMaterialB64, 'base64'));
  const body = blob.subarray(0, blob.length - FILE_MAC_LEN);
  const tag = blob.subarray(blob.length - FILE_MAC_LEN);
  if (!tagMatches(macKey, body, tag) && !tagMatches(macKey, chunkHashes(body), tag)) throw new Error('e2ee file: MAC mismatch');
  const decipher = createDecipheriv('aes-256-ctr', encKey, iv);
  return Buffer.concat([decipher.update(body), decipher.final()]);
}

