import { load } from 'cheerio';
import type { LegalSource } from './officialSources';
import { fetchOfficial, officialPolicy } from './officialSources';

interface Provision {
  jurisdiction: 'UK' | 'EU' | 'JP';
  document: string;
  unit: string;
  number: string;
  url: string;
  fetchUrl: string;
}

export function identifyProvision(value: unknown): Provision | undefined {
  if (!value || typeof value !== 'object') return;
  const { jurisdiction, document, unit, number } = value as Record<string, unknown>;
  if (typeof document !== 'string' || typeof unit !== 'string' || typeof number !== 'string') return;
  if (jurisdiction === 'JP' && /^\d{3}[A-Z]{2}\d{10}$/.test(document) && unit === 'article' && /^\d{1,4}(?:_\d{1,3}){0,2}$/.test(number)) {
    const url = `https://laws.e-gov.go.jp/law/${document}#Mp-At_${number}`;
    const fetchUrl = `https://laws.e-gov.go.jp/api/2/law_data/${document}?elm=MainProvision-Article_${number}&response_format=xml&law_full_text_format=xml`;
    return { jurisdiction, document, unit, number, url, fetchUrl };
  }
  if (!/^\d{1,4}[a-z]?$/i.test(number)) return;
  if (jurisdiction === 'UK' && /^(?:ukpga|uksi|asp|ssi|anaw|asc|wsi|nia|nisr)\/(?:18|19|20)\d{2}\/\d{1,5}$/.test(document)
    && /^(?:section|regulation|article|rule)$/.test(unit)) {
    const url = `https://www.legislation.gov.uk/${document}/${unit}/${number}`;
    return { jurisdiction, document, unit, number, url, fetchUrl: url + '/data.xml' };
  }
  if (jurisdiction === 'EU' && /^(?:3\d{4}[RLD]\d{4}|0\d{4}[RLD]\d{4}-\d{8})$/.test(document) && unit === 'article') {
    const fetchUrl = `https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:${document}`;
    return { jurisdiction, document, unit, number, url: fetchUrl + '#art_' + number, fetchUrl };
  }
}

export function parseProvision(body: string, target: Provision): LegalSource[] {
  if (target.jurisdiction === 'JP') {
    const $ = load(body, { xmlMode: true });
    if ($('law_info > law_id').text() !== target.document || $('current_revision_status').text() !== 'CurrentEnforced') return [];
    const article = $(`law_full_text > Article[Num="${target.number}"]`);
    const title = [$('revision_info > law_title').text(), article.children('ArticleTitle').text() || target.number].join(' ');
    return article.children('Paragraph').toArray().map(node => ({
      kind: 'statute' as const, jurisdiction: target.jurisdiction, url: target.url, title,
      text: $(node).find('Sentence').toArray().map(s => $(s).text().trim()).join(' ').slice(0, 2_400),
    })).filter(row => row.text.length >= 5).slice(0, 8);
  }
  const uk = target.jurisdiction === 'UK';
  const $ = load(body, uk ? { xmlMode: true } : {});
  const localId = uk ? `${target.unit}-${target.number}` : `art_${target.number}`;
  const section = $(`[id="${localId}"]`).first();
  if (!section.length) return [];
  const name = uk ? $('dc\\:title').first().text() : section.find('.eli-title').first().text();
  const title = [name.trim().slice(0, 180) || target.document, `${target.unit} ${target.number}`, target.document].join(' · ');
  const groups = uk ? section.find('P2') : section.children('div[id]').filter((_, node) => /^\d+\.\d+$/.test($(node).attr('id') ?? ''));
  const units = groups.length ? groups.toArray() : section.toArray();
  return units.map(node => {
    const item = $(node);
    const paras = item.find(uk ? 'Text' : 'p').toArray().map(p => $(p).text().trim());
    return { jurisdiction: target.jurisdiction, kind: 'statute' as const, url: target.url, title,
      text: (paras.length ? paras.join(' ') : item.text()).replace(/\s+/g, ' ').trim().slice(0, 2_400) };
  }).filter(s => s.text.length >= 8).slice(0, 8);
}

export async function readProvision(target: Provision, signal: AbortSignal): Promise<LegalSource[]> {
  const policy = officialPolicy(target.jurisdiction, '')!;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  if (target.jurisdiction === 'EU') {
    const url = `https://publications.europa.eu/resource/celex/${target.document}`;
    try {
      const publication = await fetchOfficial(url, policy, deadline, { headers: { Accept: 'application/xhtml+xml', 'Accept-Language': 'eng' } });
      const sections = parseProvision(publication.text, target);
      if (sections.length) return sections;
    } catch { deadline.throwIfAborted(); }
  }
  const result = await fetchOfficial(target.fetchUrl, policy, deadline);
  return parseProvision(result.text, target);
}
