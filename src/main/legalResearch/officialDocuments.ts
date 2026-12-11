import { load } from 'cheerio';
import { LAW_ALIASES } from '../twLaw/lawText';
import { bestPassage, fetchOfficial, officialPolicy, type LegalSource } from './officialSources';

const COURT = 'https://cons.judicial.gov.tw';
const policy = officialPolicy('TW', '')!;

function compact(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, '');
}

function line(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export async function constitutionalDecision(query: string, signal: AbortSignal): Promise<LegalSource | undefined> {
  const named = compact(query);
  const interpretation = /釋字第?([1-9]\d{0,2})號/.exec(named)?.[1];
  const judgment = /(\d{3})年憲判字第(\d+)號/.exec(named);
  let name: string;
  let address: string | undefined;
  if (interpretation) {
    name = `釋字第${interpretation}號`;
    address = `${COURT}/jcc/zh-tw/jep03/show?expno=${interpretation}`;
  } else if (judgment) {
    name = judgment[0];
    const list = load((await fetchOfficial(`${COURT}/judcurrentNew1.aspx?fid=38`, policy, signal)).text);
    const link = list('a[href*="docdata.aspx"]').toArray().find((node) => list(node).attr('title') === name);
    address = link && new URL(list(link).attr('href')!, COURT).href;
  } else return;
  if (!address) return;

  const page = await fetchOfficial(address, policy, signal);
  const $ = load(page.text);
  const title = line($('title').text()).split(' - ')[0];
  if (!compact(title).startsWith(name)) return;
  const [holding, reasons] = $('.lawPage ul.paragraphs').toArray()
    .map((section) => $(section).find('pre').toArray().map((node) => line($(node).text())));
  if (!holding?.length) return;
  const url = new URL(page.url);
  url.searchParams.delete('rn');
  const text = [...holding, bestPassage(reasons ?? [], query)].filter(Boolean).join('\n').slice(0, 1_500);
  return { title, url: url.href, text, kind: 'court', jurisdiction: 'TW' };
}

const MINISTRY_PAGE = /^https:\/\/(?:mojlaw\.moj\.gov\.tw\/LawContent(?:Reason|ExShow)\.aspx|laws\.mol\.gov\.tw\/FLAW\/FLAWDOC03\.aspx)\?/i;

function documentName(query: string): string | undefined {
  const text = query.normalize('NFKC');
  const letter = /字\s*第\s*(\d+)\s*號/.exec(text);
  if (letter) return `字第${letter[1]}號`;
  const article = /(\p{Script=Han}+)\s*第\s*(\d+)(?:\s*[-之]\s*(\d+))?\s*條(?:\s*之\s*(\d+))?/u.exec(text);
  if (!article) return;
  const [, law, number, before, after] = article;
  const branch = before ?? after;
  return `${LAW_ALIASES[law] ?? law}第${number}${branch ? `-${branch}` : ''}條`;
}

export function ministryDocument(html: string, url: string, query: string): Pick<LegalSource, 'title' | 'text'> | undefined {
  const name = MINISTRY_PAGE.test(url) ? documentName(query) : undefined;
  if (!name) return;
  const $ = load(html);
  const passages = $('pre').remove().toArray().map((node) => line($(node).text()));
  if (!compact($('body').text()).includes(name)) return;
  const longest = passages.reduce((best, passage) => passage.length > best.length ? passage : best, '');
  const text = bestPassage(passages, query) || longest.slice(0, 1_300);
  if (text) return { title: `${name} ${line($('title').text())}`.trim(), text };
}
