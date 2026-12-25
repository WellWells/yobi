import type { LawWidget } from '../../../shared/widgets/law';
import { sendLog } from '../../helpers';
import type { LegalEvidence } from '../../legalResearch/legalEvidence';
import type { LegalJurisdiction, LegalSource } from '../../legalResearch/officialSources';
import { FlowAbortError } from '../runtime';
import { runCourtRead, runCourtSearch } from './agentLegalCourt';
import { deadline, failure, finish, SourceList, type LegalToolOutcome } from './agentLegalShared';
import { runStatute } from './agentLegalStatute';

export type { LegalToolOutcome } from './agentLegalShared';

export const LEGAL_TOOLS = ['statute', 'court_search', 'court_read', 'legal_source'] as const;
export type LegalTool = typeof LEGAL_TOOLS[number];

export const STATUTE_LINE = '- "statute": Taiwan statutes and regulations from the official database (law.moj.gov.tw). Read articles: "law" (exact name or common short name, 勞基法) + "articles" ("184", "184-1", "184,185", "1~5"); paragraphs (項) and items (款) come numbered as courts cite them. Find articles: "query" (words a statute would use, space-separated, all must appear) and optionally "law". "as_of" (YYYY-MM-DD) reads the version in force on an earlier date where the history is available → returns: each article\'s official text, its link and data date, with [n] markers.';
export const COURT_SEARCH_LINE = '- "court_search": Search Taiwan court judgments (judgment.judicial.gov.tw). config keys: "query" (2-4 public legal words, no article numbers, space = all must appear, A|B = either; e.g. "詐欺 出貨|交貨 遲延"; never names or private facts; REQUIRED), "system" (civil, criminal or administrative), "court" (最高法院, 臺灣高等法院, 臺北地方法院…), "outcome" (a word of the operative part: 駁回, 無罪, 撤銷) → returns: up to five judgments, each with its id, cause, operative part and the matching passage of the court\'s reasoning, with [n] markers.';
export const COURT_READ_LINE = '- "court_read": Read one Taiwan judgment. config keys: "id" (an id or link from court_search, or a docket such as 臺灣高等法院100年度上字第434號; REQUIRED), "find" (words to jump to: returns the passages that contain them), "page" (2, 3… for the rest of a long judgment) → returns: its operative part, the reasoning text, the earlier and later instances of the case and the statutes it applied, with an [n] marker.';
export const LEGAL_SOURCE_LINE = '- "legal_source": Other official sources. config keys: "kind" (REQUIRED: official = government pages of a jurisdiction, for Taiwan also constitutional interpretations and judgments (釋字第748號), ministry letters (加班費 函釋) and legislative reasons (民法第12條 立法理由), by reference number or issue; foreign = an article of UK, EU or Japanese legislation; minimum_wage = Taiwan\'s monthly and hourly minimum wage in force on "as_of" YYYY-MM-DD, the event date), "query", for official also "jurisdiction" (TW, JP, EU, UK, US or OTHER with the country in the query), for foreign "jurisdiction" (UK, EU or JP), "document" (UK ukpga/2015/15 or uksi/2013/3134, EU CELEX 32016R0679, JP 15-character e-Gov law id), "unit" (section, regulation, rule or article) and "number" → returns: the official text with its link and date, with [n] markers.';

const LINES: Record<LegalTool, string> = {
  statute: STATUTE_LINE, court_search: COURT_SEARCH_LINE, court_read: COURT_READ_LINE, legal_source: LEGAL_SOURCE_LINE,
};
const REQUIRED: Record<LegalTool, string[]> = { statute: [], court_search: ['query'], court_read: ['id'], legal_source: ['kind'] };
const KEYS: Record<LegalTool, string[]> = {
  statute: ['law', 'articles', 'query', 'as_of'],
  court_search: ['query', 'system', 'court', 'outcome'],
  court_read: ['id', 'find', 'page'],
  legal_source: ['kind', 'query', 'jurisdiction', 'document', 'unit', 'number', 'as_of'],
};

export function isLegalTool(tool: string): tool is LegalTool {
  return (LEGAL_TOOLS as readonly string[]).includes(tool);
}

const MEANT: Readonly<Record<string, LegalTool>> = { statue: 'statute', statues: 'statute', statutes: 'statute' };
export function legalToolMeant(tool: string): string {
  return MEANT[tool] ?? tool;
}
export function legalToolLine(tool: LegalTool): string {
  return LINES[tool];
}
export function legalRequiredFields(tool: LegalTool): string[] {
  return REQUIRED[tool];
}
export function legalConfigKeys(tool: LegalTool): string[] {
  return KEYS[tool];
}

const KINDS = ['official', 'foreign', 'minimum_wage'] as const;
const AREAS: readonly LegalJurisdiction[] = ['TW', 'JP', 'EU', 'UK', 'US', 'OTHER'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NOTHING_FOUND = 'nothing official was found. Try other words or another kind; do not cite this as checked.';
const TAIWAN_SITES = 'Still nothing: give the user the site to look it up on, in a sentence naming no decision: constitutional decisions https://cons.judicial.gov.tw/, Ministry of Justice letters https://mojlaw.moj.gov.tw/, Ministry of Labor letters https://laws.mol.gov.tw/, legislative reasons https://lis.ly.gov.tw/lglawc/lglawkm.';

async function minimumWage(asOf: string, evidence: LegalEvidence | undefined, signal?: AbortSignal): Promise<LegalToolOutcome> {
  if (!DATE.test(asOf)) return failure('"as_of" (the event date, YYYY-MM-DD) is required for minimum_wage.');
  const { readWageAdjustments } = await import('../../twLaw/lawWages');
  const result = await readWageAdjustments(asOf);
  if (signal?.aborted) throw new FlowAbortError();
  const list = new SourceList();
  const lines = result.adjustments.map((row) => {
    const mark = list.add(`勞動部 基本工資／最低工資調整（${row.effective_on} 起）`, result.url, row.text, 'reference');
    return `${mark} effective ${row.effective_on}: ${row.text}`;
  });
  return finish(list, [`Minimum wage on ${asOf}. ${result.note}`, ...lines], evidence);
}

async function runLegalSource(config: Record<string, string>, evidence: LegalEvidence | undefined, signal?: AbortSignal): Promise<LegalToolOutcome> {
  const kind = (config.kind ?? '').trim().toLowerCase();
  if (!(KINDS as readonly string[]).includes(kind)) return failure(`"kind" must be one of ${KINDS.join(', ')}.`);
  if (kind === 'minimum_wage') return minimumWage((config.as_of ?? '').trim(), evidence, signal);
  const query = (config.query ?? '').trim();
  let rows: LegalSource[] = [];
  let empty = NOTHING_FOUND;
  if (kind === 'foreign') {
    const { identifyProvision, readProvision } = await import('../../legalResearch/provision');
    const target = identifyProvision({ jurisdiction: (config.jurisdiction ?? '').toUpperCase(), document: config.document?.trim(), unit: config.unit?.trim().toLowerCase(), number: config.number?.trim() });
    if (!target) return failure('give "jurisdiction" (UK, EU or JP), "document" (UK type/year/number, EU CELEX, JP e-Gov law id), "unit" and "number" exactly; for anything else use kind official.');
    rows = await readProvision(target, deadline(signal, 30_000)).catch(() => []);
  } else {
    if (!query || query.length > 120 || /https?:|www\.|[\r\n<>@]/.test(query)) return failure('"query" must be a short public legal reference or issue (no names, links or private facts).');
    const area = (config.jurisdiction ?? 'TW').toUpperCase() as LegalJurisdiction;
    if (!AREAS.includes(area)) return failure(`"jurisdiction" must be one of ${AREAS.join(', ')}.`);
    if (area === 'TW') empty = `${NOTHING_FOUND} ${TAIWAN_SITES}`;
    const { webSources } = await import('../../legalResearch/webSources');
    rows = await webSources(query, area, deadline(signal, 40_000)).catch(() => []);
  }
  if (signal?.aborted) throw new FlowAbortError();
  if (!rows.length) return failure(empty);
  const list = new SourceList();
  const lines = rows.slice(0, 6).map((row) => {
    const mark = list.add(row.title, row.url, row.text, row.kind === 'court' ? 'court' : 'reference');
    const date = row.asOf ? ` · ${row.dateBasis === 'effective' ? 'effective' : row.dateBasis === 'snapshot' ? 'data as of' : 'dated'} ${row.asOf}` : '';
    return `${mark} ${row.title}${date}\n${row.text.slice(0, 1_500)}`;
  });
  return finish(list, lines, evidence);
}

export async function runLegalTool(tool: LegalTool, config: Record<string, string>, evidence: LegalEvidence | undefined, signal?: AbortSignal, onWidget?: (widget: LawWidget) => void): Promise<LegalToolOutcome> {
  try {
    if (tool === 'statute') return await runStatute(config, evidence, signal, onWidget);
    if (tool === 'court_search') return await runCourtSearch(config, evidence, signal);
    if (tool === 'court_read') return await runCourtRead(config, evidence, signal);
    return await runLegalSource(config, evidence, signal);
  } catch (err) {
    if (err instanceof FlowAbortError || signal?.aborted) throw new FlowAbortError();
    const reason = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Legal] ${tool} failed: ${reason.slice(0, 160)}`);
    if (tool === 'court_search' && /time ?out|aborted/i.test(reason)) {
      return failure('the court search took too long. Search once more with two or three core legal words (no article numbers), or continue with what was read and say what could not be checked.');
    }
    return failure(`the official site could not be read (${reason.slice(0, 120)}). Try again once, or continue with what was read and say what could not be checked.`);
  }
}
