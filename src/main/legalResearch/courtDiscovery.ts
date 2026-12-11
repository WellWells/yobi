import { load } from 'cheerio';

interface Findings { grounds: string; holding: string; score: number }
const PARTY = /^(?:(?:公訴|起訴|抗告|上訴|聲請|訴訟|再審)意(?:旨|指)|(?:原告|被告|上訴人|被上訴人|抗告人|聲請人|檢察官|公訴人|辯護人|相對人)(?:起訴)?(?:則以|主張|抗辯|辯稱|答辯|指稱|陳稱|認被告|聲明|略以))/;
const JUDICIAL = /^(?:本院(?:之?判斷|認為|認定|查|得心證|之?認定|審酌)|法院之判斷|得心證之理由|經查|惟查|復查|查得|綜上|從而|末查|本件經查)/;
const END = /^(?:中華民國[\d一二三四五六七八九十百零○〇]{2,5}年[\d一二三四五六七八九十]{1,3}月|以上正本(?:係|證明)|附(?:件|錄)[：:]|臺灣.{2,12}地方檢察署檢察官(?:起訴書|聲請簡易判決處刑書))/;
function normalized(text: string): string {
  return text.replace(/\s+/g, '');
}

export function judgmentParagraphs(html: string): string[] {
  const $ = load(html);
  const root = $('.jud_content').first();
  root.find('script,style,noscript,.line_num,.line-number').remove();
  const modern = root.find('.htmlcontent').first();
  if (modern.children().length) return modern.children().toArray().map(el => $(el).text().trim()).filter(Boolean);
  const legacy = (root.find('.text-pre,pre').first().text() || root.text()).trim();
  const blocks: string[] = [];
  let buffer = '';
  for (const raw of legacy.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const flat = normalized(line);
    const heading = /^(?:主文|事實|犯罪事實|事實及理由|理由)$/.test(flat);
    if (heading || END.test(flat) || /^[一二三四五六七八九十]+[、．]|^[㈠-㈨]/u.test(flat)) {
      if (buffer) blocks.push(buffer);
      buffer = '';
    }
    if (heading) blocks.push(line);
    else buffer += line;
  }
  if (buffer) blocks.push(buffer);
  return blocks;
}

function units(text: string): string[] {
  if (text.length <= 650) return [text];
  const sentences = text.match(/[^。；！？]+[。；！？]?/gu) ?? [];
  const result: string[] = [];
  let buffer = '';
  for (const sentence of sentences) {
    if (buffer && buffer.length + sentence.length > 600) { result.push(buffer); buffer = ''; }
    if (sentence.length > 1_100) {
      result.push(...(sentence.match(/.{1,1050}/gu) ?? []));
    } else buffer += sentence;
  }
  if (buffer) result.push(buffer);
  return result;
}

export function courtFindings(html: string, terms: string[], focus: string[] = [], qualifiers: string[] = []): Findings | undefined {
  let section: 'preamble' | 'holding' | 'grounds' = 'preamble';
  let party = false;
  const holding: string[] = [];
  const candidates: string[] = [];
  for (const line of judgmentParagraphs(html)) {
    const plain = normalized(line);
    if (section !== 'preamble' && END.test(plain)) break;
    if (plain === '主文') { section = 'holding'; continue; }
    if (/^(?:事實及理由|事實與理由|理由|事實及證據暨理由)$/.test(plain)) { section = 'grounds'; party = false; continue; }
    if (/^(?:犯罪)?事實$/.test(plain)) { section = 'preamble'; continue; }
    if (section === 'holding') { holding.push(line); continue; }
    if (section !== 'grounds') continue;
    const lead = plain.replace(/^(?:[一二三四五六七八九十百\d]+[、.．]|[（(][一二三四五六七八九十\d]+[）)]|[㈠-㈨])+/u, '');
    if (PARTY.test(lead) || /^(?:訊據|訊之)(?:上訴人即)?被告/.test(lead)) party = true;
    if (JUDICIAL.test(lead) || /^(?:按|再按|次按|又按)/.test(lead) && /^[一二三四五六七八九十]+、/.test(plain)) party = false;
    if (!party) candidates.push(...units(line));
  }
  const scored = candidates.flatMap(text => {
    const flat = normalized(text);
    if (focus.length && !focus.some(term => flat.includes(normalized(term)))) return [];
    if (qualifiers.length && !qualifiers.some(term => flat.includes(term))) return [];
    const reported = /證稱|供稱|辯稱|辯以|主張|證述|陳稱|辯護意旨|證人.{0,20}稱/.test(flat);
    if (reported && /(?:等語|云云)(?:[（(][^）)]{1,90}[）)])?[。，；]?$/u.test(flat)) return [];
    const hits = terms.filter(term => flat.includes(normalized(term)));
    if (!hits.length || text.length < 16) return [];
    const reasoning = /可見|足認|足以|堪認|尚難|不能僅|是以|自難|不足以|無從|應認|不得|不生|違反|無庸|難認|自應|難以採信|本院認|並無不合|於法.{0,4}無據|尚非無憑|始有(?:其)?適用|僅限於/.test(flat);
    if (reported && !reasoning) return [];
    const distinction = qualifiers.length && /限於|僅於|始有(?:其)?適用|僅限|並非初次/.test(flat) ?
      30 + (flat.includes('第一審') && flat.includes('第二審') ? 15 : 0) : 0;
    const score = hits.length * 6 + Math.min(5, Math.max(...hits.map(h => h.length))) + (reasoning ? 16 : 0) + distinction;
    return [{text, score}];
  }).sort((a, b) => b.score - a.score);
  if (!scored.length) return;
  return { grounds: scored[0].text, holding: holding.join(' ').slice(0, 420), score: scored[0].score };
}
