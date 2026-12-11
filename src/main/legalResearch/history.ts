import { load } from 'cheerio';
import { articleKey, articleOrder, parseArticleRef, parseArticleSpec, type ArticleSpecItem } from '../twLaw/lawText';
import { dateNumber } from './legalDates';
import { fetchOfficial, officialPolicy, type LegalSource } from './officialSources';

const policy = officialPolicy('TW', '')!;
const ROC_DATE = '([零〇○一二三四五六七八九十百千\\d]+)\\s*年\\s*([零〇○一二三四五六七八九十\\d]+)\\s*月\\s*([零〇○一二三四五六七八九十\\d]+)\\s*日';
const PUBLICATION = new RegExp(`民國\\s*${ROC_DATE}`);
const FIXED_START = new RegExp(`(?:並)?自\\s*(?:(?:中華)?民國\\s*)?${ROC_DATE}\\s*(?:起\\s*)?施行`);
interface Notice { published: string; text: string; effective?: string }

function readDate(match: RegExpExecArray | null): string | undefined {
  if (!match) return;
  const [year, month, day] = match.slice(1, 4).map(dateNumber);
  if (!year || !month || !day || month > 12 || day > new Date(Date.UTC(year + 1911, month, 0)).getUTCDate()) return;
  return `${year + 1911}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function affected(text: string, requested: ArticleSpecItem[]): boolean {
  for (const match of text.matchAll(/第\s*([\d\s、，,之至～~-]+)\s*條/g)) {
    const parts = parseArticleSpec(match[1].replace(/\s+/g, '').replaceAll('～', '~')).items;
    if (parts.some((part) => requested.some((target) => articleOrder(target.from) <= articleOrder(part.to) && articleOrder(part.from) <= articleOrder(target.to)))) return true;
  }
  return false;
}

async function readNotices(pcode: string, asOf: string, signal: AbortSignal): Promise<Notice[]> {
  const url = historyUrl(pcode);
  const $ = load((await fetchOfficial(url, policy, signal)).text);
  return $('.law-reg-content .col-data.text-pre').toArray().flatMap((row) => {
    const paragraphs = $(row).text().split(/(?=中華民國[^年月\n]{1,9}年[^月\n]{1,4}月[^日\n]{1,4}日(?:總統|國民政府))/);
    return paragraphs.flatMap((raw): Notice[] => {
      const text = raw.trim();
      const published = readDate(PUBLICATION.exec(text));
      if (!published || published > asOf || text.length > 4_000) return [];
      const plain = text.replace(/\s+/g, '');
      const effective = /但|除[^；。]{0,40}外|另定|分別|分階段/.test(plain) || (plain.match(/施行/g)?.length ?? 0) !== 1
        ? undefined : readDate(FIXED_START.exec(plain));
      return [{ published, text, effective }];
    });
  }).sort((a, b) => b.published.localeCompare(a.published));
}

function historyUrl(pcode: string): string {
  return `https://law.moj.gov.tw/LawClass/LawHistory.aspx?pcode=${encodeURIComponent(pcode)}`;
}

const ARCHIVE = 'https://mojlaw.moj.gov.tw/';
const ministryIds = new Map<string, string>();

async function archiveId(name: string, pcode: string, signal: AbortSignal): Promise<string | undefined> {
  if (ministryIds.has(name)) return ministryIds.get(name);
  const categories = pcode.startsWith('C') ? ['A0104'] : /^[AB]/.test(pcode) ? ['A0103', 'A0101'] : [];
  for (const category of categories) {
    const directory = `${ARCHIVE}LawCategoryContentList.aspx?CID=${category}&page=1&iPageSize=40`;
    const scan = async (url: string): Promise<string[]> => {
      const $ = load((await fetchOfficial(url, policy, signal)).text);
      $('a[href^="LawContent.aspx?LSID="]').each((_, node) => {
        const id = /^LawContent\.aspx\?LSID=(FL\d+)$/i.exec($(node).attr('href') ?? '')?.[1];
        const label = $(node).text().trim();
        if (id && label) ministryIds.set(label, id);
      });
      return $('a[href*="page="]').toArray().map((node) => new URL($(node).attr('href')!, directory))
        .filter((u) => u.origin === new URL(ARCHIVE).origin && u.pathname === '/LawCategoryContentList.aspx' && u.searchParams.get('CID') === category)
        .map((u) => u.searchParams.get('page') ?? '').filter((page) => /^[2-6]$/.test(page));
    };
    const pages = await scan(directory);
    if (ministryIds.has(name)) return ministryIds.get(name);
    const last = Math.max(1, ...pages.map(Number));
    await Promise.allSettled(Array.from({ length: last - 1 }, (_, i) => scan(directory.replace('page=1', `page=${i + 2}`))));
    if (ministryIds.has(name)) return ministryIds.get(name);
  }
}

async function articleVersions(name: string, pcode: string, items: ArticleSpecItem[], asOf: string, notices: Notice[], signal: AbortSignal): Promise<LegalSource[]> {
  const id = await archiveId(name, pcode, signal).catch(() => undefined);
  if (!id) return [];
  const reads = await Promise.allSettled(items.slice(0, 3).filter((item) => articleOrder(item.from) === articleOrder(item.to)).map(async (item): Promise<LegalSource[]> => {
    const no = articleKey(item.from);
    const url = `${ARCHIVE}LawContentExtentHistory.aspx?LSID=${id}&LawNo=${no.replace('-', '.')}`;
    const $ = load((await fetchOfficial(url, policy, signal)).text);
    const link = $('tr td a[href*="LawContentExtent.aspx"]').first().text().replace(/\s/g, '');
    if (link !== `${name}第${no}條`) return [];
    const versions = $('.row .law-char').toArray().flatMap((header) => {
      const stamp = $(header).text();
      const published = readDate(PUBLICATION.exec(stamp));
      const row = $(header).parent().next('.row');
      const ref = parseArticleRef(row.find('.col-no').text());
      const text = row.find('pre').text().trim();
      if (!published || published > asOf || !ref || articleKey(ref) !== no) return [];
      return [{ published, text, original: /訂定|制定/.test(stamp) }];
    }).sort((a, b) => b.published.localeCompare(a.published));
    for (const version of versions) {
      const relevant = notices.filter((n) => n.published === version.published && (affected(n.text, [item]) ||
        (version.original && /制定公布[^。；\n]*全文/.test(n.text))));
      if (relevant.length !== 1 || !relevant[0].effective) return [];
      const effective = relevant[0].effective;
      if (effective > asOf) continue;
      if (!version.text) return [];
      return [{ title: `${name}第${no}條`, url, text: version.text, kind: 'statute', jurisdiction: 'TW', asOf: effective, dateBasis: 'effective' },
        noticeSource(name, pcode, relevant[0])];
    }
    return [];
  }));
  return reads.flatMap((read) => read.status === 'fulfilled' ? read.value : []);
}

function noticeSource(name: string, pcode: string, note: Notice): LegalSource {
  return { title: `${name} 修正沿革`, url: historyUrl(pcode), text: note.text, jurisdiction: 'TW', kind: 'agency', dateBasis: 'published', asOf: note.published };
}

export async function historicalArticles(name: string, pcode: string, items: ArticleSpecItem[], asOf: string, signal: AbortSignal): Promise<LegalSource[]> {
  const notices = await readNotices(pcode, asOf, signal).catch(() => []);
  const versions = await articleVersions(name, pcode, items, asOf, notices, signal);
  const amendments = notices.filter((n) => affected(n.text, items)).slice(0, 2).map((n) => noticeSource(name, pcode, n));
  return [...new Map([...versions.filter((s) => s.kind === 'statute'), ...amendments, ...versions.filter((s) => s.kind === 'agency')]
    .map((s) => [JSON.stringify([s.url, s.text]), s])).values()];
}
