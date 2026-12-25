import { byokIdFromUrl, byokGroupIdFromUrl, byokTypeTakesImages, isByokGroupUrl, resolveByokConcurrency } from '../../shared/types';
import type { ByokGroup } from '../../shared/types';
import { config } from '../config';
import type { ByokInstance } from '../configTypes';
import { sendLog } from '../helpers';
import { meterLlmRequest, noteKeyCooldown, noteKeyResult } from '../llmMeter';
import { classifyFailure } from '../metricsNormalize';
import { Semaphore } from '../flow/lanes';
import { BYOK_REQUEST_FAILED_PREFIX, ByokFailure, ByokRefusal, ByokToolsUnsupported } from './byokCore';
import type { ByokUsage } from './byokCore';

export const BYOK_INSTANCE_MISSING_ERROR = 'BYOK provider not found — the instance may have been deleted';
export const BYOK_GROUP_MISSING_ERROR = 'BYOK group not found — it may have been deleted';
export const BYOK_GROUP_EMPTY_ERROR = 'BYOK group has no usable keys — add at least one key to the group';

const COOLDOWN_STATUSES = new Set([429, 503]);
const DEFAULT_COOLDOWN_MS = 60_000;

export interface ByokEndpoint {
  baseUrl: string;
  apiKey: string;
  model?: string;
  label?: string;
  id?: string;
  takesImages?: true;
}

export function findByokInstanceByUrl(url: string): ByokInstance | null {
  const id = byokIdFromUrl(url);
  if (!id) return null;
  return config.byokInstances.find((instance) => instance.id === id) ?? null;
}

function findByokGroupByUrl(url: string): ByokGroup | null {
  const id = byokGroupIdFromUrl(url);
  if (!id) return null;
  return config.byokGroups.find((group) => group.id === id) ?? null;
}

export function getByokLabel(url: string): string {
  if (isByokGroupUrl(url)) return findByokGroupByUrl(url)?.name ?? 'BYOK';
  return findByokInstanceByUrl(url)?.name ?? 'BYOK';
}

function instanceConcurrency(instance: ByokInstance): number {
  return resolveByokConcurrency(instance.concurrency, instance.providerType);
}

export function byokConcurrencyCeiling(url: string): number {
  if (!isByokGroupUrl(url)) {
    const instance = findByokInstanceByUrl(url);
    return instance ? instanceConcurrency(instance) : 1;
  }
  const group = findByokGroupByUrl(url);
  if (!group) return 1;
  const total = group.memberIds.reduce((sum, memberId) => {
    const member = config.byokInstances.find((instance) => instance.id === memberId);
    return member ? sum + instanceConcurrency(member) : sum;
  }, 0);
  return Math.max(1, total);
}

function endpointForInstance(instance: ByokInstance): ByokEndpoint {
  return {
    baseUrl: instance.baseUrl,
    apiKey: instance.apiKey,
    model: instance.model,
    label: instance.name,
    id: instance.id,
    ...(byokTypeTakesImages(instance.providerType) ? { takesImages: true } : {}),
  };
}

export function byokTargetTakesImages(url: string): boolean {
  if (isByokGroupUrl(url)) {
    const group = findByokGroupByUrl(url);
    return group?.memberIds.some((memberId) => {
      const member = config.byokInstances.find((instance) => instance.id === memberId);
      return member ? byokTypeTakesImages(member.providerType) : false;
    }) ?? false;
  }
  const instance = findByokInstanceByUrl(url);
  return instance ? byokTypeTakesImages(instance.providerType) : false;
}

const groupRotation = new Map<string, number>();

const keyCooldown = new Map<string, number>();

const keySlots = new Map<string, { size: number; slot: Semaphore }>();

function slotSizeFor(id: string): number {
  const instance = config.byokInstances.find((entry) => entry.id === id);
  return instance ? instanceConcurrency(instance) : 1;
}

export function byokKeySlot(id: string): Semaphore {
  const size = slotSizeFor(id);
  const held = keySlots.get(id);
  if (held?.size === size) return held.slot;
  const slot = new Semaphore(size);
  keySlots.set(id, { size, slot });
  return slot;
}

function isKeyBusy(id: string | undefined): boolean {
  return id ? keySlots.get(id)?.slot.busy === true : false;
}

async function callInKeySlot<T>(id: string, call: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const slot = byokKeySlot(id);
  try {
    await slot.acquire(signal);
  } catch {
    throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}aborted`);
  }
  try {
    if (signal?.aborted) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}aborted`);
    return await call();
  } finally {
    slot.release();
  }
}

function cooldownUntil(id: string | undefined): number {
  return id ? keyCooldown.get(id) ?? 0 : 0;
}

export function markKeyCooling(id: string, retryAfterMs: number | undefined): void {
  keyCooldown.set(id, Date.now() + (retryAfterMs ?? DEFAULT_COOLDOWN_MS));
}

export function clearByokCooldowns(): void {
  keyCooldown.clear();
}

export function orderGroupMembers(groupId: string, members: ByokInstance[]): ByokInstance[] {
  const start = (groupRotation.get(groupId) ?? 0) % members.length;
  groupRotation.set(groupId, start + 1);
  const rotated: ByokInstance[] = [];
  for (let offset = 0; offset < members.length; offset++) {
    rotated.push(members[(start + offset) % members.length]);
  }
  const now = Date.now();
  const ready = rotated
    .filter((instance) => cooldownUntil(instance.id) <= now)
    .sort((a, b) => Number(isKeyBusy(a.id)) - Number(isKeyBusy(b.id)));
  const cooling = rotated
    .filter((instance) => cooldownUntil(instance.id) > now)
    .sort((a, b) => cooldownUntil(a.id) - cooldownUntil(b.id));
  return [...ready, ...cooling];
}

export function byokInstancesForUrl(url: string): ByokInstance[] {
  if (isByokGroupUrl(url)) {
    const group = findByokGroupByUrl(url);
    if (!group) throw new Error(BYOK_GROUP_MISSING_ERROR);
    const members = group.memberIds
      .map((memberId) => config.byokInstances.find((instance) => instance.id === memberId))
      .filter((instance): instance is ByokInstance => Boolean(instance));
    if (members.length === 0) throw new Error(BYOK_GROUP_EMPTY_ERROR);
    return members;
  }
  const instance = findByokInstanceByUrl(url);
  if (!instance) throw new Error(BYOK_INSTANCE_MISSING_ERROR);
  return [instance];
}

function resolveByokTryList(url: string): ByokEndpoint[] {
  const instances = byokInstancesForUrl(url);
  const groupId = isByokGroupUrl(url) ? byokGroupIdFromUrl(url) : null;
  return (groupId ? orderGroupMembers(groupId, instances) : instances).map(endpointForInstance);
}

export interface ByokKeyRunOptions<T> {
  signal?: AbortSignal;
  estimate: (result: T) => ByokUsage;
  accept?: (endpoint: ByokEndpoint) => boolean;
  noneAccepted?: string;
  failOver?: (err: unknown) => boolean;
}

export async function runOnByokKeys<T extends { usage: ByokUsage | null }>(
  targetUrl: string,
  call: (endpoint: ByokEndpoint) => Promise<T>,
  options: ByokKeyRunOptions<T>,
): Promise<T> {
  const { signal } = options;
  const resolved = resolveByokTryList(targetUrl);
  const tryList = options.accept ? resolved.filter(options.accept) : resolved;
  if (tryList.length === 0) throw new Error(options.noneAccepted ?? BYOK_GROUP_EMPTY_ERROR);
  return meterLlmRequest(async () => {
    let lastError: unknown;
    for (let index = 0; index < tryList.length; index++) {
      if (signal?.aborted) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}aborted`);
      const endpoint = tryList[index];
      try {
        const result = endpoint.id ? await callInKeySlot(endpoint.id, () => call(endpoint), signal) : await call(endpoint);
        noteKeyResult(endpoint.id, 'success', result.usage ?? options.estimate(result));
        return result;
      } catch (err: unknown) {
        lastError = err;
        if (signal?.aborted) throw err;
        noteKeyResult(endpoint.id, classifyFailure(err instanceof Error ? err.message : String(err)));
        if (err instanceof ByokFailure && endpoint.id && COOLDOWN_STATUSES.has(err.status ?? 0)) {
          markKeyCooling(endpoint.id, err.retryAfterMs);
          noteKeyCooldown(endpoint.id);
        }
        if (err instanceof ByokRefusal || err instanceof ByokToolsUnsupported) break;
        if (options.failOver && !options.failOver(err)) break;
        if (index < tryList.length - 1) {
          const detail = err instanceof Error ? err.message : String(err);
          sendLog(`⚠️ BYOK key "${endpoint.label ?? 'key'}" failed, trying next in group — ${detail}`);
        }
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error(`${BYOK_REQUEST_FAILED_PREFIX}all keys in the group failed`);
  }, signal);
}
