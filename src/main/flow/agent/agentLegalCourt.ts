import {
  findDocket, judgmentId, publicCourtQuery, readJudgmentById, searchJudgments, type JudgmentDocument, type JudgmentSystem,
} from '../../legalResearch/judgments';
import type { LegalEvidence } from '../../legalResearch/legalEvidence';
import { parseTaiwanDocket } from '../../legalResearch/legalDocket';
import { FlowAbortError } from '../runtime';
import { deadline, failure, finish, SourceList, type LegalToolOutcome } from './agentLegalShared';

const SYSTEMS: readonly JudgmentSystem[] = ['civil', 'criminal', 'administrative'];
const PAGE_CHARS = 3_500;
const FIND_WINDOW = 450;
const HOLDING_CHARS = 1_200;

export function holdingDirection(holding: string, title = ''): string {
  const text = holding.replace(/\s+/g, '');
  const ruling = /裁定$/.test(title.replace(/\s+/g, ''));
  if (/廢棄/.test(text) && /發回/.test(text)) {
    return 'set aside the judgment below and sent the case back: this court decided nothing on the merits, and the lower court\'s reasoning it quotes is not this court\'s view';
  }
  if (/無罪/.test(text) && !/有罪|處有期徒刑|處拘役|科罰金/.test(text)) return 'acquitted';
  if (/^(?:上訴|抗告|再抗告)駁回/.test(text) && ruling) {
    return 'appeal rejected by a ruling (裁定), usually as inadmissible: it does not decide the law or the facts, and a view it quotes from the court below is that court\'s';
  }
  if (/^上訴駁回/.test(text)) return 'appeal dismissed: the judgment below stands';
  if (/廢棄/.test(text) && /撤銷/.test(text)) return 'set aside the judgment below and annulled the decision or penalty under review';
  if (/(?:原告|聲請人|再審原告)之(?:訴|聲請)(?:及其假執行之聲請)?(?:均)?駁回/.test(text) && !/應給付|應連帶給付|應返還|應塗銷/.test(text)) return 'claim dismissed';
  return '';
}

function holdingLine(holding: string, title: string): string {
  const direction = holdingDirection(holding, title);
  return `主文: ${holding}${direction ? `\n   outcome: ${direction}` : ''}`;
}

export async function runCourtSearch(config: Record<string, string>, evidence: LegalEvidence | undefined, signal?: AbortSignal): Promise<LegalToolOutcome> {
  const query = (config.query ?? '').trim();
  if (!publicCourtQuery(query)) return failure('"query" must be a few public legal words (no names, numbers, contacts or links).');
  const system = (config.system ?? '').trim().toLowerCase();
  if (system && !(SYSTEMS as readonly string[]).includes(system)) return failure(`"system" must be one of ${SYSTEMS.join(', ')}.`);
  const hits = await searchJudgments({
    query, ...(system ? { system: system as JudgmentSystem } : {}),
    ...(config.court?.trim() ? { court: config.court.trim() } : {}), ...(config.outcome?.trim() ? { outcome: config.outcome.trim() } : {}),
  }, deadline(signal, 60_000));
  if (signal?.aborted) throw new FlowAbortError();
  if (!hits.length) {
    return failure(`no judgment matched "${query}"${config.court ? ` in ${config.court}` : ''}. Use fewer words, a broader legal term, A|B alternatives, or drop the court filter.`);
  }
  const list = new SourceList();
  const lines = hits.map((hit, i) => {
    const mark = list.add(hit.title, hit.url, [hit.holding, hit.reasoning].filter(Boolean).join('\n'), 'court');
    return [
      `${i + 1}. ${mark} ${hit.title}${hit.date ? ` · ${hit.date}` : ''}${hit.cause ? ` · 案由 ${hit.cause}` : ''} · id ${hit.id}`,
      hit.holding ? `   ${holdingLine(hit.holding, hit.title)}` : '',
      hit.reasoning ? `   court's reasoning (excerpt): ${hit.reasoning}` : '',
    ].filter(Boolean).join('\n');
  });
  lines.push('These are excerpts. Open the ones you rely on with court_read (its "find" jumps to a passage) before describing their facts or reasons.');
  return finish(list, lines, evidence);
}

function windows(text: string, words: string[]): string[] {
  const hits: number[] = [];
  for (const word of words) {
    for (let at = text.indexOf(word); at >= 0 && hits.length < 12; at = text.indexOf(word, at + word.length)) hits.push(at);
  }
  const spans: [number, number][] = [];
  for (const at of hits.sort((a, b) => a - b)) {
    const start = Math.max(0, at - FIND_WINDOW);
    const end = Math.min(text.length, at + FIND_WINDOW);
    const last = spans[spans.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else spans.push([start, end]);
  }
  return spans.slice(0, 4).map(([start, end]) => `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`);
}

function render(doc: JudgmentDocument, list: SourceList, find: string, page: number): string[] {
  const holding = doc.sections.find((section) => section.name === '主文');
  const rest = doc.sections.filter((section) => section !== holding).map((section) => `【${section.name}】\n${section.text}`).join('\n');
  const mark = list.add(doc.title, doc.url, doc.sections.map((section) => section.text).join('\n'), 'court');
  const lines = [`${mark} ${doc.title}${doc.date ? ` · ${doc.date}` : ''}${doc.cause ? ` · 案由 ${doc.cause}` : ''} · id ${doc.id}`];
  if (doc.history.length) lines.push(`Instances of this case (court's list): ${doc.history.map((row) => row.desc).join(' / ')}`);
  if (doc.laws.length) lines.push(`Statutes the court applied: ${doc.laws.slice(0, 12).join('、')}`);
  if (holding) {
    const direction = holdingDirection(holding.text, doc.title);
    lines.push(`【主文】\n${holding.text.slice(0, HOLDING_CHARS)}${direction ? `\nOutcome: ${direction}` : ''}`);
  }
  const words = find.split(/\s+/).filter((word) => word.length > 1);
  if (words.length) {
    const found = windows(rest, words);
    lines.push(found.length ? `Passages containing ${words.join(' / ')}:\n${found.join('\n---\n')}` : `No passage contains ${words.join(' / ')}. Page 1 follows.`);
    if (found.length) return lines;
  }
  const pages = Math.max(1, Math.ceil(rest.length / PAGE_CHARS));
  const current = Math.min(Math.max(1, page), pages);
  lines.push(rest.slice((current - 1) * PAGE_CHARS, current * PAGE_CHARS));
  if (current < pages) lines.push(`(page ${current} of ${pages}; "page": "${current + 1}" continues, "find" jumps to words)`);
  return lines;
}

export async function runCourtRead(config: Record<string, string>, evidence: LegalEvidence | undefined, signal?: AbortSignal): Promise<LegalToolOutcome> {
  const ref = (config.id ?? '').trim();
  if (!ref) return failure('"id" is required: an id or link from court_search, or a docket.');
  const page = Number.parseInt(config.page ?? '1', 10);
  const wait = deadline(signal, 45_000);
  let id = judgmentId(ref);
  if (!id) {
    const docket = parseTaiwanDocket(ref);
    if (!docket) return failure('"id" is not a judgment id, link or docket (court, year, type and number, e.g. 臺灣高等法院100年度上字第434號).');
    const found = await findDocket(docket, wait);
    if (signal?.aborted) throw new FlowAbortError();
    if (!found.length) return failure(`no judgment under ${docket.query} was found. Check the court, year, type and number; do not name it as checked.`);
    if (found.length > 1) {
      return { observation: `Several decisions are filed under ${docket.query}; read the one you mean by its id:\n${found.slice(0, 8).map((row) => `- ${row.title} · id ${row.id}`).join('\n')}`, status: 'ok' };
    }
    id = found[0].id;
  }
  const doc = await readJudgmentById(id, wait);
  if (signal?.aborted) throw new FlowAbortError();
  if (!doc) return failure('the judgment page could not be read. Try once more or rely on the court_search excerpt, saying it was not read in full.');
  const list = new SourceList();
  return finish(list, render(doc, list, (config.find ?? '').trim(), Number.isFinite(page) ? page : 1), evidence);
}
