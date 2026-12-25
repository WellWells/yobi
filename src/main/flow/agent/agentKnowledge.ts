import { logAccess } from './agentAccessLog';
import { agentAccess } from './agentAccess';
import { limitsAgentFiles } from '../../../shared/agentAccess';
import { agentReadFilter } from './agentSandbox';
import { config } from '../../config';
import { sendLog } from '../../helpers';
import { isByokTargetUrl } from '../../../shared/types';
import type { AgentStageLabel } from '../../../shared/types';
import { basesByName, knowledgeBasesNamedIn, parseKbCitationUrl } from '../../../shared/knowledgeBase';
import type { KnowledgeBase, KnowledgeFileScope } from '../../../shared/knowledgeBase';
import { maskSecrets } from '../../../shared/secretMask';
import { fenceUntrusted } from '../../../shared/promptFencing';
import { isLeanPromptProvider, standardWebBudget, synthesisBudget } from '../../search/budgets';
import type { SynthesisBudget } from '../../search/budgets';
import { buildCitedPrompt, linkifyCitations, synthesize } from '../../search/synthesize';
import type { SearchAsker, SourceDoc } from '../../search/types';
import { knowledgeCutLabel } from '../../../shared/knowledgeStatus';
import type { KnowledgeCut } from '../../../shared/knowledgeStatus';
import { getLangCache, t } from '../../i18n';
import { ensureKnowledgeBaseFresh, knowledgeBaseIndex, onKbStatus } from '../../knowledge/kbStore';
import { retrieveKbDocs } from '../../knowledge/kbRetrieve';
import { FlowAbortError } from '../runtime';
import { withStopSignal } from '../stopSignal';
import type { ResearchSource } from './agentCitations';

export interface KnowledgeScopeEntry {
  id: string;
  name: string;
  picked?: boolean;
  files?: readonly string[];
}

function scopedLister(list: KbDocumentLister, files: KnowledgeFileScope | undefined): KbDocumentLister {
  if (!files) return list;
  return (kb) => {
    const only = files[kb.id];
    return only ? list(kb).filter((file) => only.includes(file.path)) : list(kb);
  };
}

function scopeOf(entries: readonly KnowledgeScopeEntry[]): KnowledgeFileScope | undefined {
  const limited = entries.filter((entry) => entry.files);
  return limited.length > 0 ? Object.fromEntries(limited.map((entry) => [entry.id, entry.files ?? []])) : undefined;
}

export function knowledgeEntriesFor(allowed: readonly string[] | 'all', picked: readonly string[], words: string): KnowledgeScopeEntry[] {
  if (allowed !== 'all' && allowed.length === 0) return [];
  const bases = (config.knowledgeBases ?? []).filter((kb) => allowed === 'all' || allowed.includes(kb.id));
  const named = new Set([...picked, ...knowledgeBasesNamedIn(words, bases)]);
  return bases.map((kb) => ({ id: kb.id, name: kb.name, ...(named.has(kb.id) ? { picked: true } : {}) }));
}

export async function readableKnowledge(entries: KnowledgeScopeEntry[], record: readonly string[] | true = []): Promise<KnowledgeScopeEntry[]> {
  if (!entries.length) return entries;
  if (!limitsAgentFiles(agentAccess())) {
    if (record === true) for (const entry of entries) logAccess('knowledge', 'allowed', { target: entry.name });
    return entries;
  }
  const filter = await agentReadFilter();
  if (!filter) return entries;
  const kept: KnowledgeScopeEntry[] = [];
  for (const entry of entries) {
    const kb = config.knowledgeBases.find((base) => base.id === entry.id);
    if (!kb) continue;
    const reason = await filter(kb.folder, undefined, true);
    if (record === true || reason !== 'allowed') {
      logAccess('knowledge', reason, { target: kb.name, via: record === true || record.includes(kb.id) ? 'policy' : 'discovery' });
    }
    if (reason === 'allowed') kept.push(entry);
  }
  return kept;
}

export function missingSelectedLibrary(
  ids: readonly string[] | undefined, candidates: KnowledgeScopeEntry[], allowed: KnowledgeScopeEntry[],
): boolean {
  return candidates.some(({ id }) => ids?.includes(id) && !allowed.some((entry) => entry.id === id));
}

function names(entries: readonly KnowledgeScopeEntry[]): string {
  return entries.map((entry) => `"${entry.name}"`).join(', ');
}

export const KB_BRIEF_NAMES_MAX = 120;

function listedNames(entries: readonly KnowledgeScopeEntry[]): string {
  const ordered = [...entries.filter((entry) => entry.picked), ...entries.filter((entry) => !entry.picked)];
  const shown: string[] = [];
  let used = 0;
  for (const entry of ordered) {
    const name = `"${entry.name}"${entry.picked ? ' (picked)' : ''}`;
    if (shown.length > 0 && used + name.length > KB_BRIEF_NAMES_MAX) break;
    shown.push(name);
    used += name.length + 2;
  }
  const rest = ordered.length - shown.length;
  return rest > 0 ? `${shown.join(', ')} +${rest} more` : shown.join(', ');
}

export function knowledgeBrief(entries: readonly KnowledgeScopeEntry[]): string {
  const picked = entries.some((entry) => entry.picked);
  return `- "kb_search": Cited answers from the user's own files: ${listedNames(entries)}. For their work or files, first: before connectors or research. config: "query" (REQUIRED), "base" (name; omit = ${picked ? 'picked' : 'all'}), "files" ("true" lists them).`;
}

export const KB_SEARCH_LINE = '- "kb_search": Search the user\'s own document folders (knowledge bases) and answer from them with citations [n] to the files. For anything about their work, projects, policies or documents use it first, before connectors or research; if it finds nothing, say so rather than answering from memory. config keys: "query" (keywords in the documents\' language — names, terms, numbers; REQUIRED), "base" (a knowledge base\'s name; omit = the one the user picked, else all), "files" ("true" = list the documents instead) → returns: a cited answer, or the file list.';

export interface KnowledgeToolContext {
  entries: readonly KnowledgeScopeEntry[];
  providerUrl: string;
  asker?: SearchAsker;
  signal?: AbortSignal;
  onStage?: (label: AgentStageLabel, detail?: string) => void;
}

export interface KnowledgeToolOutcome {
  observation: string;
  status: 'ok' | 'error';
  sources?: ResearchSource[];
}

const FILE_LIST_MAX = 200;
const BYOK_KB_BUDGET: SynthesisBudget = { bytes: 240_000, charsPlusBreaks: 80_000 };

function budgetFor(providerUrl: string): SynthesisBudget {
  if (!isByokTargetUrl(providerUrl)) return standardWebBudget(providerUrl);
  const window = synthesisBudget(providerUrl);
  return { bytes: Math.min(window.bytes, BYOK_KB_BUDGET.bytes), charsPlusBreaks: Math.min(window.charsPlusBreaks, BYOK_KB_BUDGET.charsPlusBreaks) };
}

function chosenBases(raw: string, entries: readonly KnowledgeScopeEntry[], all: readonly KnowledgeBase[]): KnowledgeBase[] | string {
  const allowed = all.filter((kb) => entries.some((entry) => entry.id === kb.id));
  const wanted = raw.trim();
  if (wanted) {
    const called = basesByName(wanted, allowed, (text, name) => text === name);
    const named = allowed.filter((kb) => kb.id.toLowerCase() === wanted.toLowerCase() || called.includes(kb));
    const loose = named.length > 0 ? named : basesByName(wanted, allowed, (text, name) => name.includes(text) || text.includes(name));
    return loose.length > 0 ? loose : `ERROR: no knowledge base is called "${raw}". The ones you can search: ${names(entries)}.`;
  }
  const picked = allowed.filter((kb) => entries.some((entry) => entry.id === kb.id && entry.picked));
  return picked.length > 0 ? picked : allowed;
}

export function fileList(bases: readonly KnowledgeBase[], from = 1, list: KbDocumentLister = (kb) => knowledgeBaseIndex(kb).files()): string {
  const start = Math.max(1, Math.floor(from));
  const end = start + FILE_LIST_MAX - 1;
  const lines: string[] = [];
  let seen = 0;
  for (const kb of bases) {
    const files = list(kb);
    const first = seen + 1;
    seen += files.length;
    const shown = files.slice(Math.max(0, start - first), Math.max(0, end - first + 1));
    if (shown.length === 0) continue;
    lines.push(`${kb.name} (${files.length} documents):`);
    for (const file of shown) lines.push(`- ${file.path}${file.error ? ' (no readable text)' : ''}`);
  }
  if (seen === 0) return 'No documents yet.';
  if (start > seen) return `Only ${seen} documents: "files": "true" lists from the first.`;
  const last = Math.min(end, seen);
  lines.unshift(`Documents ${start}–${last} of ${seen}:`);
  if (seen > last) lines.push(`… ${seen - last} more: "files": "${last + 1}" lists the next ones.`);
  return lines.join('\n');
}

export function knowledgeOnlyBases(
  state: { knowledgeOnly?: true; knowledgeIds?: readonly string[]; knowledgeFiles?: KnowledgeFileScope },
  entries: readonly KnowledgeScopeEntry[],
  all: readonly KnowledgeBase[] = config.knowledgeBases ?? [],
): { entries: KnowledgeScopeEntry[]; bases: KnowledgeBase[] } | null {
  if (!state.knowledgeOnly) return null;
  const attached = new Set(state.knowledgeIds ?? []);
  const kept = entries.filter((entry) => attached.has(entry.id)).map((entry) => {
    const files = state.knowledgeFiles?.[entry.id];
    return { ...entry, picked: true, ...(files ? { files } : {}) };
  });
  return { entries: kept, bases: all.filter((kb) => kept.some((entry) => entry.id === kb.id)) };
}

export const KB_ONLY_LIST_MAX = 200;
export const KB_ONLY_LIST_CHARS = 4_000;

export type KbDocumentLister = (kb: KnowledgeBase) => ReadonlyArray<{ path: string; error: string }>;

function documentList(bases: readonly KnowledgeBase[], list: KbDocumentLister): string {
  const lines: string[] = [];
  let shown = 0;
  let total = 0;
  let used = 0;
  for (const kb of bases) {
    const files = list(kb);
    total += files.length;
    const head = `${kb.name} (${files.length} documents):`;
    lines.push(head);
    used += head.length + 1;
    for (const file of files) {
      const line = `- ${file.path}${file.error ? ' (no readable text)' : ''}`;
      if (shown >= KB_ONLY_LIST_MAX || used + line.length + 1 > KB_ONLY_LIST_CHARS) break;
      lines.push(line);
      used += line.length + 1;
      shown += 1;
    }
  }
  if (total > shown) lines.push(`… ${total - shown} more not listed: "kb_search" with "files": "true" lists them, ${FILE_LIST_MAX} at a time.`);
  return lines.join('\n');
}

export function knowledgeOnlyRules(
  bases: readonly KnowledgeBase[],
  list: KbDocumentLister = (kb) => knowledgeBaseIndex(kb).files(),
  files?: KnowledgeFileScope,
): string[] {
  if (bases.length === 0) {
    return [
      '- The user limited this conversation to a knowledge base that has been removed since: there is no document',
      '  left to answer from, and no tool. "finish" on step 1 saying exactly that, and that a new conversation has',
      '  no such limit. Never answer from memory, general knowledge or the web instead.',
    ];
  }
  const where = names(bases.map((kb) => ({ id: kb.id, name: kb.name })));
  return [
    `- The user chose to ask ONLY the knowledge base ${where}: answer only from its documents — never from`,
    '  memory, general knowledge or the web.',
    ...(files
      ? ['- The user picked only the documents listed below: the base\'s other documents are out of reach; never', '  claim to have read them.']
      : []),
    '- "Files", "documents", "here" and "these" mean its documents, listed below. What they say comes from',
    '  "kb_search"; a question about which documents there are is answered from the list on step 1.',
    '- When the documents do not say it, "finish" saying so plainly and what they do cover. Never fill the gap.',
    '- A greeting, a lone word, or asking what you can do: "finish" on step 1, "done": true, no question',
    '  (what you do: search these documents and answer from them, with sources).',
    '',
    'DOCUMENTS IN THE KNOWLEDGE BASE:',
    fenceUntrusted('documents', documentList(bases, scopedLister(list, files))),
  ];
}

async function freshen(bases: readonly KnowledgeBase[], ctx: KnowledgeToolContext): Promise<string[]> {
  const missing: string[] = [];
  for (const kb of bases) {
    if (ctx.signal?.aborted) throw new FlowAbortError();
    const stop = onKbStatus((status) => {
      if (status.id === kb.id && status.state === 'indexing' && status.total > 0) ctx.onStage?.('indexing', `${status.done}/${status.total}`);
    });
    try {
      await ensureKnowledgeBaseFresh(kb, { uiLanguage: config.locale, ...(ctx.signal ? { signal: ctx.signal } : {}) });
    } catch (err) {
      if (ctx.signal?.aborted) throw new FlowAbortError();
      sendLog(`📚 [Agent] kb_search: ${kb.name}: ${err instanceof Error ? err.message : String(err)}`);
      missing.push(kb.id);
    } finally {
      stop();
    }
  }
  if (ctx.signal?.aborted) throw new FlowAbortError();
  return missing;
}

async function freshBases(chosen: readonly KnowledgeBase[], ctx: KnowledgeToolContext): Promise<{ bases: KnowledgeBase[]; missing: string[] }> {
  let bases = chosen;
  for (;;) {
    const missing = await freshen(bases, ctx);
    const now = config.knowledgeBases.filter((kb) => chosen.some(({ id }) => id === kb.id));
    if (now.every((kb) => bases.some(({ id, folder }) => id === kb.id && folder === kb.folder))) return { bases: now, missing };
    bases = now;
  }
}

export function withReadLimits(docs: readonly SourceDoc[], bases: readonly KnowledgeBase[], label: (cut: KnowledgeCut) => string): SourceDoc[] {
  return docs.map((doc) => {
    const at = parseKbCitationUrl(doc.url);
    const kb = at ? bases.find((base) => base.id === at.kbId) : undefined;
    const cut = kb && at ? knowledgeBaseIndex(kb).fileByPath(at.rel)?.cut : undefined;
    if (!cut) return doc;
    const where = 'page' in cut ? `up to page ${cut.page} of ${cut.pages}` : `the first ${cut.chars} of ${cut.total} characters`;
    return { ...doc, title: `${doc.title} (${label(cut)})`, text: `${doc.text}\n\n(Only part of this file is indexed: ${where}.)` };
  });
}

export async function runKnowledgeSearch(cfg: Record<string, string>, ctx: KnowledgeToolContext): Promise<KnowledgeToolOutcome> {
  if (ctx.signal?.aborted) throw new FlowAbortError();
  const chosen = chosenBases(cfg.base ?? '', ctx.entries, config.knowledgeBases);
  if (typeof chosen === 'string') return { observation: chosen, status: 'error' };
  if (chosen.length === 0) return { observation: 'ERROR: no knowledge base is available to this run.', status: 'error' };
  if ((await readableKnowledge(chosen, true)).length !== chosen.length) {
    return { observation: 'ERROR: Agent permissions restrict this knowledge base.', status: 'error' };
  }
  const { bases, missing } = await freshBases(chosen, ctx);
  if ((await readableKnowledge(bases, bases.map((kb) => kb.id))).length !== bases.length) {
    return { observation: 'ERROR: Agent permissions changed during indexing.', status: 'error' };
  }
  const usable = bases.filter((kb) => !missing.includes(kb.id));
  if (usable.length === 0) {
    return { observation: `ERROR: the folder of ${names(chosen.map((kb) => ({ id: kb.id, name: kb.name })))} is not there; tell the user to check it in Settings.`, status: 'error' };
  }
  const missingNote = missing.length > 0
    ? `\n(Not searched — folder missing: ${chosen.filter((kb) => missing.includes(kb.id)).map((kb) => kb.name).join(', ')}.)`
    : '';
  const page = cfg.files === 'true' ? 1 : /^\d+$/.test(cfg.files ?? '') ? Number(cfg.files) : 0;
  const scope = scopeOf(ctx.entries);
  if (page > 0) {
    return { observation: maskSecrets(fileList(usable, page, scopedLister((kb) => knowledgeBaseIndex(kb).files(), scope)), false) + missingNote, status: 'ok' };
  }

  const query = (cfg.query ?? '').trim();
  const words = ctx.asker?.words.trim() ?? '';
  if (!query && !words) return { observation: 'ERROR: "query" is required: the keywords to look for.', status: 'error' };
  const read = retrieveKbDocs(
    usable.map((kb) => ({ kb, index: knowledgeBaseIndex(kb), ...(scope?.[kb.id] ? { only: scope[kb.id] } : {}) })),
    [query, words].filter(Boolean),
    budgetFor(ctx.providerUrl),
  );
  const docs = withReadLimits(read, usable, (cut) => {
    const { key, vars } = knowledgeCutLabel(cut);
    return t(getLangCache(), key, vars);
  });
  const where = names(usable.map((kb) => ({ id: kb.id, name: kb.name })));
  sendLog(`📚 [Agent] kb_search "${query}" in ${usable.map((kb) => kb.name).join(', ')} → ${docs.length} file(s)`);
  if (docs.length === 0) {
    return {
      observation: `Nothing in ${where} matches "${query}". Try the documents' own words (synonyms, the formal term, a number or name), or "files": "true" to see what is there; if it is not there, say so.${missingNote}`,
      status: 'ok',
    };
  }
  ctx.onStage?.('analyzing');
  const prompt = buildCitedPrompt({
    query: query || words,
    docs,
    locale: config.locale,
    lean: isLeanPromptProvider(ctx.providerUrl),
    ...(words ? { asker: words } : {}),
    ...(ctx.asker?.uiLanguage ? { uiLanguage: true } : {}),
  });
  const answer = (await withStopSignal(ctx.signal, () => synthesize(prompt, ctx.providerUrl))).trim();
  if (ctx.signal?.aborted) throw new FlowAbortError();
  if (!answer) return { observation: 'ERROR: the answer from the knowledge base came back empty.', status: 'error' };
  return {
    observation: `Answer from the knowledge base ${where} — cite its [n] as given:\n${linkifyCitations(maskSecrets(answer, false), docs)}${missingNote}`,
    status: 'ok',
    sources: docs.map((doc) => ({ title: doc.title, link: doc.url })),
  };
}
