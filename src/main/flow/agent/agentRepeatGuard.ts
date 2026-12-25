import type { AgentTurnRecord, SkillType } from '../../../shared/types';
import { AGENT_ASK_TOOL, AGENT_NOTE_TOOL } from '../../../shared/types';
import { WRITE_TOOLS } from './agentCall';
import type { RunSetup } from './agentRunSetup';
import { callSignature } from './callSignature';
import { resolveToolContract } from './contractRegistry';
import type { ActionRecord } from './evidenceLedger';
import type { Fact } from './toolContracts';
import type { AgentWriteOutcome } from './writeOutcome';

export interface RepeatGuard {
  signatures: Map<string, number>;
  readsBeforeChange: Set<string>;
  touchedBeforeChange: Set<string>;
  triedAgain: Set<string>;
  unsentChanges: Map<string, number>;
  leftToUser: Set<string>;
}

const NOT_RUN = 'ERROR: not run:';

export function neverRan(observation: string): boolean {
  return observation.startsWith(NOT_RUN);
}

export const TRY_ONCE_MORE = 'This may be temporary: the same call may be sent once more, unchanged.';

export function allowOneMoreTry({ signatures, triedAgain }: RepeatGuard, signature: string): boolean {
  if (triedAgain.has(signature)) return false;
  triedAgain.add(signature);
  signatures.delete(signature);
  return true;
}

export function forgetReadsBeside(repeats: RepeatGuard): void {
  forgetBefore(repeats, 'touched');
}

function forgetBefore({ signatures, readsBeforeChange, touchedBeforeChange }: RepeatGuard, changed: NonNullable<AgentTurnRecord['changed']>): void {
  for (const set of changed === 'change' ? [readsBeforeChange, touchedBeforeChange] : [readsBeforeChange]) {
    for (const signature of set) signatures.delete(signature);
    set.clear();
  }
}

interface SettledCall {
  write?: boolean;
  landed?: boolean;
  unsure?: boolean;
  unsent?: boolean;
  touched?: boolean;
  transientBlock?: boolean;
  handedOver?: string;
}

function countChange(writes: AgentWriteOutcome, { unsentChanges, leftToUser }: RepeatGuard, result: SettledCall, label: string): void {
  if (result.handedOver) {
    const given = `mcp:${result.handedOver}`;
    leftToUser.add(given);
    writes.attempted -= unsentChanges.get(given) ?? 0;
    unsentChanges.delete(given);
  }
  if (!result.write || (result.unsent && leftToUser.has(label))) return;
  writes.attempted += 1;
  if (result.unsure) writes.unconfirmed = (writes.unconfirmed ?? 0) + 1;
  else if (result.landed) writes.succeeded += 1;
  else if (result.unsent) unsentChanges.set(label, (unsentChanges.get(label) ?? 0) + 1);
}

export function settleBookkeeping(
  repeats: RepeatGuard,
  writes: AgentWriteOutcome,
  result: SettledCall,
  { label, signature }: { label: string; signature: string },
): Pick<AgentTurnRecord, 'changed'> {
  const { signatures, readsBeforeChange, touchedBeforeChange } = repeats;
  countChange(writes, repeats, result, label);
  if (result.transientBlock) signatures.delete(signature);
  const changed = result.landed || result.unsure ? 'change' : result.touched ? 'touched' : undefined;
  if (changed) forgetBefore(repeats, changed);
  if (!result.write) (changed ? touchedBeforeChange : readsBeforeChange).add(signature);
  return changed ? { changed } : {};
}

export function repeatsFrom({ options, ledger, mcpIndex }: RunSetup, changesBefore: readonly ActionRecord[]): RepeatGuard {
  const repeats: RepeatGuard = {
    signatures: new Map(), readsBeforeChange: new Set(), touchedBeforeChange: new Set(), triedAgain: new Set(), unsentChanges: new Map(), leftToUser: new Set(),
  };
  const { signatures, readsBeforeChange, touchedBeforeChange, triedAgain, leftToUser } = repeats;
  const savedAt = changesBefore.reduce((latest, { at }) => (at > latest ? at : latest), '');
  const savedSteps = (options.resumeFrom ?? [])
    .reduce((count, entry, index) => (entry.tool === AGENT_ASK_TOOL || (entry.at !== undefined && entry.at <= savedAt) ? index + 1 : count), 0);
  const olderFacts: Fact[] = [];
  for (const [index, entry] of (options.resumeFrom ?? []).entries()) {
    const signature = callSignature(entry.tool, entry.config);
    const connector = entry.tool.startsWith('mcp:');
    if (entry.changed) forgetBefore(repeats, entry.changed);
    if (!entry.outdated && (entry.status === 'ok' || (entry.changed && !connector))) signatures.set(signature, index + 1);
    if (entry.changed && !WRITE_TOOLS.has(entry.tool as SkillType) && !connector) touchedBeforeChange.add(signature);
    if (entry.mayRetry) triedAgain.add(signature);
    else if (entry.status !== 'ok' && !entry.changed && !entry.outdated && triedAgain.has(signature)
      && !signatures.has(signature) && !neverRan(entry.observation)) {
      signatures.set(signature, index + 1);
      readsBeforeChange.add(signature);
    }
    if (entry.status !== 'ok' || entry.tool === AGENT_ASK_TOOL || entry.tool === AGENT_NOTE_TOOL) continue;
    ledger.addObservation(`${JSON.stringify(entry.config)}\n${entry.observation}`);
    if (!connector && !entry.changed && !WRITE_TOOLS.has(entry.tool as SkillType)) readsBeforeChange.add(signature);
    const handle = connector ? mcpIndex.byHandle.get(entry.config.server ?? '') : undefined;
    const tool = handle?.tools.find((candidate) => candidate.name === entry.tool.slice('mcp:'.length));
    if (!handle || !tool) continue;
    try {
      const args = JSON.parse(entry.config.arguments ?? '{}') as Record<string, unknown>;
      const contract = resolveToolContract(handle.serverId, tool);
      if (contract.userFinishes) leftToUser.add(`mcp:${contract.userFinishes}`);
      const found = contract.extractFacts?.(args, entry.observation) ?? [];
      if (index < savedSteps) olderFacts.push(...found);
      else ledger.add(found);
      if (contract.risk(args) === 'read') (entry.changed ? touchedBeforeChange : readsBeforeChange).add(signature);
    } catch {
    }
  }
  if (olderFacts.length > 0) ledger.addOlder(olderFacts);
  return repeats;
}
