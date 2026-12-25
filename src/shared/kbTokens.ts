const LETTER_FORMS = /[臺０-９Ａ-Ｚａ-ｚ]/g;
const FULL_WIDTH_OFFSET = 0xfee0;

export function foldLetterForms(text: string): string {
  return text.replace(LETTER_FORMS, (char) => (char === '臺' ? '台' : String.fromCharCode(char.charCodeAt(0) - FULL_WIDTH_OFFSET)));
}

export function searchForm(text: string): string {
  return foldLetterForms(text).replace(/İ/g, 'I').toLowerCase();
}

const CJK_RUN = /[㐀-鿿豈-﫿぀-ヿ가-힯]+/g;

function pairs(run: string): string[] {
  const chars = [...run];
  if (chars.length === 1) return chars;
  const out: string[] = [];
  for (let i = 0; i < chars.length - 1; i++) out.push(chars[i] + chars[i + 1]);
  return out;
}

export function bigramText(text: string): string {
  return foldLetterForms(text).replace(CJK_RUN, (run) => ` ${pairs(run).join(' ')} `);
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}_]*/gu;

const QUERY_STOP = new Set([
  'the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'and', 'or', 'is', 'are', 'what', 'how', 'which', 'who', 'when', 'where', 'why',
  '的', '了', '是', '在', '和', '與', '及', '或', '嗎', '呢', '吧', '我', '你', '他', '她', '它',
]);

const PAIR_STOP = new Set([
  '什麼', '甚麼', '怎麼', '如何', '哪些', '哪個', '是否', '有沒', '沒有', '可以', '請問', '一下', '告訴', '幫我', '我們', '你們', '他們',
  '什么', '怎么', '哪个', '请问', '告诉', '帮我', '我们', '你们', '他们', '这个', '那个', '這個', '那個',
]);

export function queryTerms(text: string, keepCommon = false): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  const add = (term: string): void => {
    if (seen.has(term) || (!keepCommon && (QUERY_STOP.has(term) || PAIR_STOP.has(term)))) return;
    seen.add(term);
    terms.push(term);
  };
  const rest = searchForm(text).replace(CJK_RUN, (run) => {
    for (const pair of pairs(run)) add(pair);
    return ' ';
  });
  for (const word of rest.match(WORD) ?? []) add(word);
  return terms;
}

export function searchTerms(queries: readonly string[]): string[][] {
  return queries.map((query, i) => {
    const terms = queryTerms(query);
    return terms.length === 0 && i === 0 ? queryTerms(query, true) : terms;
  });
}

const INSIDE_WORD = /^(?:\p{Script=Latin}{2}|\p{N}{2})$/u;

export function holdsTerm(text: string, term: string): boolean {
  const insideWord = (edge: number): boolean => INSIDE_WORD.test(text.slice(Math.max(0, edge - 1), edge + 1));
  for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + 1)) {
    if (!insideWord(at) && (term.length > 2 || !insideWord(at + term.length))) return true;
  }
  return false;
}

export function ftsMatch(terms: readonly string[]): string {
  return terms.map((term) => `"${term.replace(/"/g, '""')}"`).join(' OR ');
}
