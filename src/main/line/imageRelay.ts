import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { pcInUse } from '../../shared/lineAccountsConfig';
import { imageMime, outgoingFile } from '../botChat/imageDelivery';
import { config } from '../config';
import { FlowUserError, markPartlyDelivered } from '../flow/userError';

interface ImageRelay {
  source: string;
  target: string;
  owner: string;
  name: string;
}

interface Binding extends ImageRelay {
  id: string;
}

const bindings = new Map<string, Binding>();
let account = '';
let credential = '';

function fingerprint(): string {
  const token = config.line.channelAccessToken.trim();
  return token ? createHash('sha256').update(token).digest('hex') : '';
}

export function setImageRelayAccount(id: string): void {
  const next = id ? fingerprint() : '';
  if (id !== account || next !== credential) bindings.clear();
  account = id;
  credential = next;
}

function allowed(source: string): boolean {
  if (!account || !credential || !config.line.enabled || credential !== fingerprint()) return false;
  if (!config.lineReaderEnabled || !pcInUse(config.lineAccounts)) return false;
  if (account === source || config.line.blockedUsers.includes(source)) return false;
  if (/^U[0-9a-f]{32}$/.test(source)) return config.line.pairing.pairedUsers.some((u) => u.userId === source);
  return /^[CR][0-9a-f]{32}$/.test(source) && Object.hasOwn(config.line.groupPermissions, source);
}

function binding(source: string): Binding | undefined {
  const saved = bindings.get(source);
  if (saved && !allowed(source)) {
    bindings.delete(source);
    return undefined;
  }
  return saved;
}

export function imageRelayId(source: string): string | null {
  return binding(source)?.id ?? null;
}

export function hasImageRelay(source: string): boolean {
  return imageRelayId(source) !== null;
}

function unavailable(): FlowUserError {
  return new FlowUserError('flow.error.lineImageFileUnavailable', {}, 'No authorized LINE image file route');
}

async function checkTarget({ source, target, name, owner }: ImageRelay): Promise<void> {
  if (!allowed(source) || !/^u[0-9a-f]{32}$/.test(owner) || !/^[cu][0-9a-f]{32}$/.test(target)
    || target === owner || target === account.toLowerCase() || !name.trim()) throw unavailable();
  if (!source.startsWith('U')) {
    const { getBotAudience } = await import('../botPermissions/audience');
    const { groups } = await getBotAudience('line');
    if (!groups.some((g) => g.id === source && !g.pending && g.reachability !== 'removed')) throw unavailable();
  }
  const { getSharedLineService } = await import('./sharedService');
  const { listLineSelfTargets } = await import('../lineSelf/targets');
  const { ownId, targets } = await listLineSelfTargets(getSharedLineService());
  if (ownId !== owner || !targets.some((t) => t.id === target && t.name === name && t.sendable === 'ready')) {
    throw unavailable();
  }
}

export async function imageRelays(change?: unknown): Promise<ImageRelay[]> {
  if (change !== undefined) {
    if (!change || typeof change !== 'object') throw unavailable();
    const { source, target, owner, name } = change as Partial<ImageRelay>;
    if (!source || typeof source !== 'string' || typeof target !== 'string') throw unavailable();
    if (target === '') bindings.delete(source);
    else {
      if (typeof owner !== 'string' || typeof name !== 'string') throw unavailable();
      const proposed = { source, target, owner, name };
      const previous = bindings.get(source);
      const active = account;
      const key = credential;
      try {
        await checkTarget(proposed);
      } catch {
        throw unavailable();
      }
      if (!allowed(source) || active !== account || key !== credential || previous !== bindings.get(source)) throw unavailable();
      bindings.set(source, { ...proposed, id: randomUUID() });
    }
  }
  return [...bindings.keys()].flatMap((source) => {
    const saved = binding(source);
    return saved ? [{ source, target: saved.target, name: saved.name, owner: saved.owner }] : [];
  });
}

export async function sendImageRelay(source: string, files: readonly string[], compression?: string, signal?: AbortSignal): Promise<void> {
  const saved = binding(source);
  if (!saved || !files.length || files.some((f) => !/^https?:\/\//i.test(f) && (!isAbsolute(f) || !imageMime(f)))) throw unavailable();
  let sent = 0;
  try {
    for (const input of files) {
      signal?.throwIfAborted();
      const file = await outgoingFile(input, compression, signal);
      const { getSharedLineService } = await import('./sharedService');
      const authorize = (owner: string, target: string): void => {
        signal?.throwIfAborted();
        if (binding(source) !== saved || owner !== saved.owner || target !== saved.target) throw unavailable();
      };
      try {
        await checkTarget(saved);
        authorize(saved.owner, saved.target);
      } catch {
        if (bindings.get(source) === saved) bindings.delete(source);
        throw unavailable();
      }
      const result = await getSharedLineService().sendFiles({
        to: saved.target, files: [file], dryRun: false, allowDuplicate: true, asFile: true, authorize,
      });
      if (result.sent_count !== 1) throw new FlowUserError('flow.error.lineSelfFilesUnsent', { count: String(files.length - sent) }, 'LINE image file delivery failed');
      sent++;
    }
  } catch (error) {
    signal?.throwIfAborted();
    const failure = error instanceof FlowUserError ? error : unavailable();
    throw sent ? markPartlyDelivered(failure) : failure;
  }
}
