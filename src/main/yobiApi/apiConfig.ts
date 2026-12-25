import { isIP } from 'node:net';
import { DEFAULT_YOBI_API_CONFIG, LOGIN_NAME_MAX, YOBI_API_DEFAULT_PORT, YOBI_API_LOOPBACK, loginNameOf, plainAddress } from '../../shared/yobiApi';
import type { YobiApiConfig, YobiApiKey, YobiLogin } from '../../shared/yobiApi';
import { isPersonId } from '../people/peopleConfig';
import { LOGIN_HASH } from './passwords';

const KEY_HASH = /^[0-9a-f]{64}$/;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const NOT_FOR_A_PHONE = /^(?:0\.0\.0\.0|127\.[\d.]+|::1?)$/;

export function normalizeApiHost(value: unknown): string {
  const host = plainAddress(text(value));
  return isIP(host) && !NOT_FOR_A_PHONE.test(host) ? host : YOBI_API_LOOPBACK;
}

export function normalizeApiPort(value: unknown): number {
  return Number.isInteger(value) && Number(value) >= 1_024 && Number(value) <= 65_535 ? Number(value) : YOBI_API_DEFAULT_PORT;
}

export function grantedFlowIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && id.trim() !== '').map((id) => id.trim()))];
}

function normalizeKey(value: unknown): YobiApiKey | null {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const id = text(raw.id);
  const keyHash = text(raw.keyHash);
  if (!id || !KEY_HASH.test(keyHash)) return null;
  const lastUsedAt = text(raw.lastUsedAt);
  const askHash = text(raw.askHash);
  const full = raw.access === 'full' && raw.kind === undefined;
  if (raw.access === 'member') {
    if (raw.kind !== undefined || !isPersonId(raw.person)) return null;
    return {
      id,
      name: text(raw.name) || 'iPhone',
      keyHash,
      access: 'member',
      person: raw.person,
      ...(raw.plainOk === true ? { plainOk: true as const } : {}),
      ...(raw.password === true ? { password: true as const } : {}),
      createdAt: text(raw.createdAt),
      ...(lastUsedAt ? { lastUsedAt } : {}),
    };
  }
  const flows = grantedFlowIds(raw.flows);
  return {
    id,
    name: text(raw.name) || 'iPhone',
    keyHash,
    ...(full && KEY_HASH.test(askHash) ? { askHash } : {}),
    ...(raw.kind === 'program' ? { kind: 'program' as const } : {}),
    ...(full ? { access: 'full' as const } : {}),
    ...(full && raw.plainOk === true ? { plainOk: true as const } : {}),
    ...(full && raw.password === true ? { password: true as const } : {}),
    ...(flows.length > 0 ? { flows } : {}),
    createdAt: text(raw.createdAt),
    ...(lastUsedAt ? { lastUsedAt } : {}),
  };
}

function normalizeLogins(value: unknown): YobiLogin[] {
  const logins: YobiLogin[] = [];
  for (const one of Array.isArray(value) ? value : []) {
    const raw = one && typeof one === 'object' ? one as Record<string, unknown> : {};
    const [name, hash, person] = [text(raw.name), text(raw.hash), raw.person];
    if (!name || name.length > LOGIN_NAME_MAX || !LOGIN_HASH.test(hash) || (person !== undefined && !isPersonId(person))) continue;
    if (logins.some((login) => login.person === person || loginNameOf(login.name) === loginNameOf(name))) continue;
    logins.push({ name, ...(person === undefined ? {} : { person }), hash });
  }
  return logins;
}

export function normalizeYobiApi(value: unknown): YobiApiConfig {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    enabled: raw.enabled === true,
    host: normalizeApiHost(raw.host),
    port: normalizeApiPort(raw.port),
    targetUrl: text(raw.targetUrl),
    logins: normalizeLogins(raw.logins),
    joinRequests: raw.joinRequests === true,
    keys: Array.isArray(raw.keys)
      ? raw.keys.map(normalizeKey).filter((key): key is YobiApiKey => key !== null)
      : [...DEFAULT_YOBI_API_CONFIG.keys],
  };
}
