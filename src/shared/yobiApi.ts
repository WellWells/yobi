import type { Person, PersonPatch } from './people';

export const API_KEY_PATTERN = 'yobi_[A-Za-z0-9_-]{43}';
export const PAIR_TOKEN_PATTERN = '[A-Za-z0-9_-]{22}';
export const PAIR_CODE_LENGTH = 6;

export const LOGIN_NAME_MAX = 40;
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 200;

export function loginNameOf(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase();
}

export function passwordOf(password: string): string {
  return password.normalize('NFKC');
}

export type LoginProblem = 'name' | 'taken' | 'short' | 'easy' | 'gone';

export function loginProblem(name: string, password: string): LoginProblem | null {
  const account = loginNameOf(name);
  const chosen = passwordOf(password);
  if (!account || account.length > LOGIN_NAME_MAX) return 'name';
  if (chosen.length < PASSWORD_MIN || chosen.length > PASSWORD_MAX) return 'short';
  const easy = /^\d+$/.test(chosen) || new Set(chosen).size < 6 || (account.length > 2 && chosen.toLowerCase().includes(account));
  return easy ? 'easy' : null;
}

export const YOBI_API_DEFAULT_PORT = 8799;
export const YOBI_API_LOOPBACK = '127.0.0.1';
export const YOBI_API_ASK_PATH = '/api/ask';
export const YOBI_API_RUN_PATH = '/api/run';
export const YOBI_API_MCP_PATH = '/api/mcp';

export type YobiKeyAccess = 'full' | 'member' | 'ask';

export interface YobiApiKey {
  id: string;
  name: string;
  keyHash: string;
  askHash?: string;
  kind?: 'program';
  access?: 'full' | 'member';
  person?: string;
  plainOk?: true;
  password?: true;
  flows?: string[];
  createdAt: string;
  lastUsedAt?: string;
}

export interface YobiLogin {
  name: string;
  person?: string;
  hash: string;
}

export interface YobiApiConfig {
  enabled: boolean;
  host: string;
  port: number;
  targetUrl: string;
  logins: YobiLogin[];
  joinRequests: boolean;
  keys: YobiApiKey[];
}

export const DEFAULT_YOBI_API_CONFIG: YobiApiConfig = {
  enabled: false,
  host: YOBI_API_LOOPBACK,
  port: YOBI_API_DEFAULT_PORT,
  targetUrl: '',
  logins: [],
  joinRequests: false,
  keys: [],
};

export type YobiApiStatus = 'off' | 'running' | 'reconnecting' | 'error';

export interface YobiApiAddress {
  address: string;
  kind: 'loopback' | 'tailscale' | 'lan';
}

export interface YobiHomeAddress {
  address: string;
  name: string;
}

export interface YobiApiKeyView {
  id: string;
  name: string;
  kind: 'phone' | 'program';
  access: YobiKeyAccess;
  person?: string;
  password?: true;
  flows?: string[];
  createdAt: string;
  lastUsedAt?: string;
}

export interface IssuedYobiApiKey {
  id: string;
  name: string;
  key: string;
  askUrl: string;
  phoneAskUrl?: string;
}

export interface YobiPairing {
  id: string;
  url: string;
  linkUrl: string;
  homeUrl: string;
  code: string;
  expiresAt: string;
}

export interface YobiJoinView {
  id: string;
  name: string;
  device: string;
  check: string;
  via: YobiApiAddress['kind'];
  askedAt: string;
  person?: string;
  me?: true;
}

export type YobiJoinAs = { person: string } | { add: PersonPatch } | { me: true };

export function joinWaits({ person, me }: YobiJoinView): boolean {
  return person === undefined && !me;
}

export interface YobiJoinResult {
  ok: boolean;
  snapshot: YobiApiSnapshot;
}

export interface YobiApiSnapshot {
  enabled: boolean;
  host: string;
  port: number;
  targetUrl: string;
  logins: Omit<YobiLogin, 'hash'>[];
  joinRequests: boolean;
  joins: YobiJoinView[];
  status: YobiApiStatus;
  error?: string;
  addresses: YobiApiAddress[];
  hostKind?: YobiApiAddress['kind'];
  homeUrl?: string;
  keys: YobiApiKeyView[];
  people: Person[];
  paired?: { pairing: string; name: string };
  spentPairing?: string;
}

export interface YobiApiActionResult {
  ok: boolean;
  message?: string;
  snapshot: YobiApiSnapshot;
}

export interface YobiApiKeyResult {
  issued: IssuedYobiApiKey;
  snapshot: YobiApiSnapshot;
}

export interface PersonSaveResult {
  id: string | null;
  snapshot: YobiApiSnapshot;
}

export interface YobiLoginResult {
  problem?: LoginProblem;
  snapshot: YobiApiSnapshot;
}

export interface YobiApiServerPatch {
  host?: string;
  port?: number;
  joinRequests?: boolean;
}

export interface YobiConnectRequest {
  person?: string;
  lan?: { address: string };
}

export type YobiConnectResult =
  | { state: 'ready'; pairing: YobiPairing; cutsOff: boolean; snapshot: YobiApiSnapshot }
  | { state: 'askLan'; addresses: YobiHomeAddress[]; cutsOff: boolean; snapshot: YobiApiSnapshot }
  | { state: 'noNetwork'; snapshot: YobiApiSnapshot }
  | { state: 'error'; message: string; snapshot: YobiApiSnapshot };

export function plainAddress(address: string | undefined): string {
  return (address ?? '').replace(/^::ffff:/i, '').toLowerCase();
}
