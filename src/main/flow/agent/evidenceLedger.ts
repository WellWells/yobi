import type {
  ActionBoundary, ActionOutcome, Fact, FailureClass, LedgerView, OutcomeNotice, ToolRisk, VerificationResult,
} from './toolContracts';

export interface ActionRecord {
  runId: string;
  step: number;
  serverId: string;
  server: string;
  tool: string;
  title?: string;
  args: Record<string, unknown>;
  risk: ToolRisk;
  targetKey: string | null;
  signature: string;
  label: string;
  at: string;
  verdict: 'ready' | 'blocked';
  boundary?: ActionBoundary;
  reasons?: { code: string; message: string }[];
  confirmed?: 'auto' | 'approved' | 'denied';
  outcome?: ActionOutcome;
  failure?: FailureClass;
  summary?: string;
  answer?: string;
  notice?: OutcomeNotice;
  verification?: VerificationResult;
  pending?: true;
  exact?: string[];
  edited?: string[];
  recheck?: { of?: string; at: string; outcome?: ActionOutcome; notice?: OutcomeNotice; verification?: VerificationResult };
}

export interface EvidenceSnapshot {
  facts: Fact[];
  actions: ActionRecord[];
  observations?: string[];
  userWords?: string;
}

export interface EvidenceLedger extends LedgerView {
  add: (facts: readonly Fact[]) => void;
  addOlder: (facts: readonly Fact[]) => void;
  addObservation: (text: string) => void;
  addUserWords: (text: string) => void;
  actions: ActionRecord[];
  priorActions: readonly ActionRecord[];
  checked: Set<string>;
  absorb: (snapshot: EvidenceSnapshot) => void;
  snapshot: (withObservations?: boolean) => EvidenceSnapshot;
}

const MIN_CHECKED_VALUE = 6;
const MAX_OBSERVATION_CHARS = 600_000;
const MAX_PERSISTED_FACTS = 400;
const MAX_PRIOR_OBSERVATIONS = 60;

export function actionId(record: Pick<ActionRecord, 'runId' | 'step'>): string {
  return `${record.runId}#${record.step}`;
}

export function sentButNotFound(record: ActionRecord): boolean {
  return record.risk === 'external' && record.outcome === 'claimed' && record.verification?.status === 'not_found';
}

export function wasMade(record: ActionRecord): boolean {
  return record.verdict === 'ready' && record.confirmed !== 'denied' && record.outcome !== undefined && record.outcome !== 'failed';
}

function squash(text: string): string {
  return text.toLowerCase().replace(/[-\s]/g, '');
}

export function createLedger(userWords: string, prior?: EvidenceSnapshot): EvidenceLedger {
  const facts = new Map<string, Fact>();
  const observations: string[] = [];
  let observedChars = 0;
  let words = userWords;
  const priorActions: ActionRecord[] = [];

  const add = (incoming: readonly Fact[]): void => {
    for (const fact of incoming) {
      const id = `${fact.kind}:${fact.key.toLowerCase()}`;
      const existing = facts.get(id);
      const source = existing?.source === 'runtime' ? 'runtime' : fact.source;
      facts.delete(id);
      facts.set(id, { ...fact, source, fields: { ...existing?.fields, ...fact.fields } });
    }
  };

  const addObservation = (text: string): void => {
    if (!text) return;
    observations.push(text);
    observedChars += text.length;
    while (observedChars > MAX_OBSERVATION_CHARS && observations.length > 1) {
      observedChars -= observations.shift()!.length;
    }
  };

  const haystacks = (): string[] => [words, ...observations];

  const ledger: EvidenceLedger = {
    get userWords() { return words; },
    actions: [],
    get priorActions() { return priorActions; },
    checked: new Set<string>(),
    add,
    addOlder: (older) => {
      const held = [...facts.values()];
      facts.clear();
      add(older);
      add(held);
    },
    addObservation,
    addUserWords: (text) => { if (text.trim()) words = `${words}\n${text}`; },
    facts: (kind) => [...facts.values()].filter((fact) => fact.kind === kind),
    fact: (kind, key) => facts.get(`${kind}:${key.toLowerCase()}`),
    hasValue: (raw) => {
      const value = raw.trim();
      if (value.length < MIN_CHECKED_VALUE) return true;
      const sources = haystacks();
      if (sources.some((text) => text.includes(value))) return true;
      const lower = value.toLowerCase();
      if (sources.some((text) => text.toLowerCase().includes(lower))) return true;
      if (value.length < 20) return false;
      const squashed = squash(value);
      return sources.some((text) => squash(text).includes(squashed));
    },
    absorb: (snapshot) => {
      add(snapshot.facts);
      for (const text of snapshot.observations ?? []) addObservation(text);
    },
    snapshot: (withObservations = false) => ({
      facts: [...facts.values()].slice(-MAX_PERSISTED_FACTS),
      actions: [...ledger.actions],
      ...(withObservations ? { observations: [...observations] } : {}),
    }),
  };

  if (prior) {
    add(prior.facts);
    priorActions.push(...prior.actions);
    for (const text of (prior.observations ?? []).slice(-MAX_PRIOR_OBSERVATIONS)) addObservation(text);
    if (prior.userWords) ledger.addUserWords(prior.userWords);
  }
  return ledger;
}

export function withTypedWords(ledger: EvidenceLedger, typed: readonly string[]): EvidenceLedger {
  if (typed.length === 0) return ledger;
  const named = new Set(typed.map((one) => one.trim().toLowerCase()));
  return Object.create(ledger, {
    userWords: { get: () => [ledger.userWords, ...typed].join('\n') },
    hasValue: { value: (value: string) => named.has(value.trim().toLowerCase()) || ledger.hasValue(value) },
  }) as EvidenceLedger;
}

export function allActions(ledger: EvidenceLedger): ActionRecord[] {
  return [...ledger.priorActions, ...ledger.actions];
}

export function mergeSnapshots(snapshots: readonly EvidenceSnapshot[]): EvidenceSnapshot {
  return {
    facts: snapshots.flatMap((snapshot) => snapshot.facts),
    actions: snapshots.flatMap((snapshot) => snapshot.actions),
    observations: snapshots.flatMap((snapshot) => snapshot.observations ?? []),
    userWords: snapshots.map((snapshot) => snapshot.userWords ?? '').filter(Boolean).join('\n'),
  };
}
