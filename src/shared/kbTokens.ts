const CJK_RUN = /[㐀-鿿豈-﫿぀-ヿ가-힯]+/g;

function pairs(run: string): string[] {
  const chars = [...run];
  if (chars.length === 1) return chars;
  const out: string[] = [];
  for (let i = 0; i < chars.length - 1; i++) out.push(chars[i] + chars[i + 1]);
  return out;
}

export function bigramText(text: string): string {
  return text.replace(CJK_RUN, (run) => ` ${pairs(run).join(' ')} `);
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

export function queryTerms(text: string): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  const add = (term: string): void => {
    const key = term.toLowerCase();
    if (seen.has(key) || QUERY_STOP.has(key) || PAIR_STOP.has(key)) return;
    seen.add(key);
    terms.push(key);
  };
  const rest = text.replace(CJK_RUN, (run) => {
    for (const pair of pairs(run)) add(pair);
    return ' ';
  });
  for (const word of rest.match(WORD) ?? []) add(word);
  return terms;
}

export function ftsMatch(terms: readonly string[]): string {
  return terms.map((term) => `"${term.replace(/"/g, '""')}"`).join(' OR ');
}
