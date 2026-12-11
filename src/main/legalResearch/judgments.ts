import { load } from 'cheerio';
import { courtFindings, judgmentParagraphs } from './courtDiscovery';
import { ymd } from '../twLaw/lawText';
import { fetchOfficial, officialPolicy } from './officialSources';
import { isRequestedDocket, parseTaiwanDocket, type TaiwanDocket } from './legalDocket';

const COURT = 'https://judgment.judicial.gov.tw/FJUD/';
const FORM_URL = new URL('Default_AD.aspx', COURT).href;
const policy = officialPolicy('TW', '')!;

export type JudgmentSystem = 'civil' | 'criminal' | 'administrative';
const SYSTEM_CODE: Record<JudgmentSystem, string> = { civil: 'V', criminal: 'M', administrative: 'A' };

export interface JudgmentHit {
  id: string;
  title: string;
  url: string;
  date?: string;
  cause: string;
  holding: string;
  reasoning: string;
}

export interface JudgmentSearch {
  query: string;
  system?: JudgmentSystem;
  court?: string;
  outcome?: string;
}

interface Candidate { title: string; url: string; id: string; subject: string }

export function fjudKeywords(query: string): { expression: string; terms: string[] } {
  const clean = query.normalize('NFKC').replace(/[「」『』"“”]/g, ' ').trim();
  if (/[&+()]/.test(clean)) {
    const terms = clean.split(/[\s&+()-]+/).filter((term) => term.length > 1);
    return { expression: clean.replace(/\s+/g, '&'), terms };
  }
  const groups = clean.split(/\s+/).map((part) => part.split(/[|/｜／]/).map((word) => word.trim()).filter((word) => word.length > 1))
    .filter((words) => words.length > 0).slice(0, 6);
  const expression = groups.map((words) => (words.length > 1 ? `(${words.join('+')})` : words[0])).join('&');
  return { expression, terms: [...new Set(groups.flat())] };
}

export function publicCourtQuery(query: string): boolean {
  return query.length >= 2 && query.length <= 120 &&
    !/(?:@|https?:\/\/|www\.|[A-Z][12]\d{8}|(?:\+?886[ -]?)?0?9\d{2}[- ]?\d{3}[- ]?\d{3}|\d{8,}|[\r\n{}<>])/i.test(query);
}

async function emptyForm(signal: AbortSignal): Promise<{ form: ReturnType<typeof load>; data: URLSearchParams } | undefined> {
  const form = load((await fetchOfficial(FORM_URL, policy, signal)).text);
  const data = new URLSearchParams();
  form('input[type=hidden][name]').each((_, node) => {
    data.set(form(node).attr('name')!, form(node).attr('value') ?? '');
  });
  const submit = form('#btnQry');
  const name = submit.attr('name');
  if (!name) return undefined;
  data.set(name, submit.attr('value') ?? '');
  return { form, data };
}

async function candidates(data: URLSearchParams, signal: AbortSignal, docket?: TaiwanDocket): Promise<Candidate[]> {
  const results = load((await fetchOfficial(FORM_URL, policy, signal, { method: 'POST', body: data })).text);
  const list = results('iframe#iframe-data').attr('src');
  if (!list) return [];
  const listUrl = new URL(list, FORM_URL);
  if (listUrl.origin !== new URL(COURT).origin || !listUrl.pathname.endsWith('/qryresultlst.aspx')) return [];
  const links = load((await fetchOfficial(listUrl.href, policy, signal)).text);
  const found = new Map<string, Candidate>();
  for (const node of links('a[href]').toArray()) {
    const link = new URL(links(node).attr('href')!, listUrl);
    const id = link.searchParams.get('id');
    if (link.origin !== listUrl.origin || !link.pathname.endsWith('/data.aspx') || link.searchParams.get('ty') !== 'JD' || !id) continue;
    const title = links(node).text().trim().replace(/（[\d.]+K）$/i, '');
    if (!title || found.has(id) || (docket && !isRequestedDocket(docket, id, title))) continue;
    if (docket?.document && !title.includes(docket.document)) continue;
    const subject = links(node).closest('tr').find('td').last().text().trim();
    found.set(id, { title, subject, id, url: judgmentUrl(id) });
  }
  return [...found.values()];
}

export function judgmentUrl(id: string): string {
  return `${COURT}data.aspx?ty=JD&id=${encodeURIComponent(id)}`;
}

function dateOf(id: string): string | undefined {
  const date = /,(\d{8})(?:,\d+)?$/.exec(id)?.[1];
  return date ? ymd(date) : undefined;
}

async function readPage(id: string, signal: AbortSignal): Promise<string> {
  const page = await fetchOfficial(judgmentUrl(id), policy, signal);
  const resolved = new URL(page.url);
  if (resolved.origin !== new URL(COURT).origin || !resolved.pathname.endsWith('/data.aspx') ||
      resolved.searchParams.get('ty') !== 'JD' || resolved.searchParams.get('id') !== id) return '';
  return page.text;
}

function selectCourts(form: ReturnType<typeof load>, wanted: string): string[] {
  const fold = (name: string): string => name.replaceAll('台', '臺').replace(/\s+/g, '');
  const target = fold(wanted);
  const options = form('select[name=jud_court] option[value]').toArray();
  const exact = options.filter((node) => fold(form(node).text()) === target);
  const partial = options.filter((node) => fold(form(node).text()).includes(target));
  return (exact.length ? exact : partial).map((node) => form(node).attr('value')!).filter(Boolean);
}

export async function searchJudgments(search: JudgmentSearch, signal: AbortSignal, limit = 5): Promise<JudgmentHit[]> {
  const { expression, terms } = fjudKeywords(search.query);
  if (!expression || !terms.length) return [];
  const empty = await emptyForm(signal);
  if (!empty || !empty.form('input[name=jud_kw]').length) return [];
  const { form, data } = empty;
  data.set('jud_kw', expression);
  if (search.system && form('input[name=jud_sys]').toArray().some((node) => form(node).attr('value') === SYSTEM_CODE[search.system!])) {
    data.set('jud_sys', SYSTEM_CODE[search.system]);
  }
  if (search.court) {
    const courts = selectCourts(form, search.court);
    if (!courts.length) return [];
    for (const court of courts) data.append('jud_court', court);
  }
  if (search.outcome && form('input[name=jud_jmain]').length) data.set('jud_jmain', search.outcome.trim().slice(0, 20));
  const found = await candidates(data, signal);
  const rank = (link: Candidate): number => terms.filter((term) => link.subject.includes(term)).length * 5 +
    (/最高法院|最高行政法院/.test(link.title) ? 2 : /高等/.test(link.title) ? 1 : 0) + (link.title.includes('判決') ? 1 : 0);
  const picked = [...new Set([...found.slice(0, 2), ...[...found].sort((a, b) => rank(b) - rank(a))])].slice(0, limit + 1);
  const reads = await Promise.allSettled(picked.map(async (link) => {
    const html = await readPage(link.id, signal);
    const findings = html ? courtFindings(html, terms, []) : undefined;
    return findings ? { link, ...findings } : undefined;
  }));
  signal.throwIfAborted();
  return reads.flatMap((read) => (read.status === 'fulfilled' && read.value ? [read.value] : []))
    .sort((a, b) => b.score - a.score).slice(0, limit)
    .map(({ link, grounds, holding }) => ({
      id: link.id, title: link.title, url: link.url, cause: link.subject, holding: holding.slice(0, 300), reasoning: grounds.slice(0, 700),
      ...(dateOf(link.id) ? { date: dateOf(link.id) } : {}),
    }));
}

export interface JudgmentSection { name: string; text: string }
export interface JudgmentDocument {
  id: string;
  title: string;
  url: string;
  date?: string;
  cause: string;
  sections: JudgmentSection[];
  history: { desc: string; url?: string }[];
  laws: string[];
}

const HEADING = /^(?:主文|事實|犯罪事實|理由|事實及理由|事實與理由|事實及證據暨理由|犯罪事實及理由)$/;
const END = /^(?:中華民國[\d一二三四五六七八九十百零○〇]{2,5}年[\d一二三四五六七八九十]{1,3}月|以上正本(?:係|證明))/;

export function judgmentSections(html: string): JudgmentSection[] {
  const sections: JudgmentSection[] = [];
  let current: JudgmentSection | undefined;
  for (const line of judgmentParagraphs(html)) {
    const plain = line.replace(/\s+/g, '');
    if (HEADING.test(plain)) {
      current = { name: plain, text: '' };
      sections.push(current);
      continue;
    }
    if (!current) continue;
    if (END.test(plain)) {
      current = { name: '附記', text: '' };
      sections.push(current);
    }
    current.text += `${current.text ? '\n' : ''}${line.trim()}`;
  }
  return sections.filter((section) => section.text.trim());
}

function header(html: string): { title: string; cause: string } {
  const $ = load(html);
  const cells = $('#jud .col-td').not('.jud_content').toArray().map((node) => $(node).text().replace(/\s+/g, ' ').trim());
  return { title: cells[0] ?? '', cause: cells[2] ?? '' };
}

function sideRequests(html: string): { history?: string; laws?: string } {
  const history = /url:\s*"(\.\.\/controls\/GetJudHistory\.ashx\?jid=[^"]+)"/.exec(html)?.[1];
  const laws = /url:\s*"(\.\.\/controls\/GetJudRelatedLaw\.ashx\?pkid=[^"]+)"/.exec(html)?.[1];
  return { ...(history ? { history } : {}), ...(laws ? { laws } : {}) };
}

interface SideList { list?: { desc?: unknown; href?: unknown }[] }

async function sideList(path: string | undefined, signal: AbortSignal): Promise<{ desc: string; url?: string }[]> {
  if (!path) return [];
  try {
    const url = new URL(path, `${COURT}data.aspx`);
    if (url.origin !== new URL(COURT).origin) return [];
    const body = JSON.parse((await fetchOfficial(url.href, policy, signal)).text) as SideList;
    return (body.list ?? []).flatMap((row) => {
      const desc = typeof row.desc === 'string' ? row.desc.replace(/\s+/g, ' ').trim() : '';
      if (!desc) return [];
      const href = typeof row.href === 'string' && row.href ? new URL(row.href, url) : undefined;
      const id = href?.searchParams.get('id');
      return [{ desc, ...(href && href.origin === url.origin && id ? { url: judgmentUrl(id) } : {}) }];
    }).slice(0, 12);
  } catch {
    signal.throwIfAborted();
    return [];
  }
}

export function judgmentId(ref: string): string | undefined {
  const text = ref.trim();
  if (/^[A-Z]{3,6},\d{1,3},[^,\s]{1,12},\d{1,7},\d{8}(?:,\d{1,3})?$/.test(text)) return text;
  try {
    const url = new URL(text);
    const id = url.searchParams.get('id');
    return url.hostname === 'judgment.judicial.gov.tw' && id ? judgmentId(id) : undefined;
  } catch {
    return undefined;
  }
}

export async function readJudgmentById(id: string, signal: AbortSignal): Promise<JudgmentDocument | undefined> {
  const html = await readPage(id, signal);
  if (!html) return undefined;
  const sections = judgmentSections(html);
  if (!sections.length) return undefined;
  const { title, cause } = header(html);
  const side = sideRequests(html);
  const [history, laws] = await Promise.all([sideList(side.history, signal), sideList(side.laws, signal)]);
  return {
    id, url: judgmentUrl(id), title: title || id, cause, sections, history,
    laws: laws.map((row) => row.desc), ...(dateOf(id) ? { date: dateOf(id) } : {}),
  };
}

export async function findDocket(docket: TaiwanDocket, signal: AbortSignal): Promise<{ id: string; title: string }[]> {
  const empty = await emptyForm(signal);
  if (!empty) return [];
  const { form, data } = empty;
  if (!form('select[name=jud_court]').length || !form('input[name=jud_case]').length) return [];
  if (docket.court) {
    const courts = selectCourts(form, docket.court);
    if (!courts.length) return [];
    for (const court of courts) data.append('jud_court', court);
  }
  data.set('jud_year', docket.year);
  data.set('jud_case', docket.type.replaceAll('臺', '台'));
  data.set('jud_no', docket.number);
  data.set('jud_no_end', docket.number);
  return (await candidates(data, signal, docket)).map(({ id, title }) => ({ id, title }));
}

export { parseTaiwanDocket };
