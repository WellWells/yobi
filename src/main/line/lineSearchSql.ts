import { isGoSpace } from './lineGoText';
import { cardWords } from './lineCard';
import { goTrimSpace } from './lineMessageParts';
import { CONTENT_TYPE_FILTERS, contentTypeCode } from './schema';

export const SEARCH_TYPE_NAMES: readonly string[] = [...[...CONTENT_TYPE_FILTERS, 'event', 'unsent'].sort(), 'url', 'notice'];

export type HasColumn = (column: string) => boolean;

function col(name: string, has: HasColumn): string {
  return has(name) ? name : 'NULL';
}

export function unsentSql(has: HasColumn): string {
  return has('_attribute') ? 'coalesce(_attribute,0)=1' : '0';
}

export function eventSql(has: HasColumn): string {
  return `(${has('_type') ? 'coalesce(_type,0)=3' : '0'} OR _contentType=18)`;
}

function notUnsentSql(has: HasColumn): string {
  return has('_attribute') ? 'coalesce(_attribute,0)<>1' : '1';
}

export function plainKindSql(has: HasColumn): string {
  return `NOT (${eventSql(has)} OR ${unsentSql(has)})`;
}

function jsonText(colExpr: string, key: string): string {
  return `CASE WHEN json_valid(${colExpr}) THEN nullif(json_extract(${colExpr},'$.${key}'),'') END`;
}

function metaText(has: HasColumn, ...keys: string[]): string {
  const c = col('_contentMetadata', has);
  return keys.map((k) => jsonText(c, k)).join(',');
}

function renamedSql(has: HasColumn): string {
  const meta = col('_contentMetadata', has);
  const ev = col('_eventInfo', has);
  return `CASE
 WHEN _contentType=18 THEN CASE WHEN json_valid(${meta}) AND json_extract(${meta},'$.LOC_KEY')='C_PN' THEN
  (SELECT CASE WHEN instr(a,char(30))>0 THEN substr(a,1,instr(a,char(30))-1) ELSE a END
   FROM (SELECT substr(v,instr(v,char(30))+1) AS a FROM (SELECT json_extract(${meta},'$.LOC_ARGS') AS v) WHERE instr(v,char(30))>0)) END
 WHEN json_valid(${ev}) AND CAST(json_extract(${ev},'$.type') AS INTEGER)=18 AND json_type(${ev},'$.param')='text' THEN json_extract(${ev},'$.param')
END`;
}

export function visibleSql(has: HasColumn): string {
  const text = col('_text', has);
  const urlPreview = col('_urlPreview', has);
  const contentInfo = col('_contentInfo', has);
  const location = col('_location', has);
  return `CASE
 WHEN ${unsentSql(has)} THEN ''
 WHEN ${eventSql(has)} THEN coalesce(${renamedSql(has)},'')
 WHEN _contentType=0 THEN coalesce(${text},'') || CASE WHEN json_valid(${urlPreview}) THEN coalesce((SELECT group_concat(coalesce(json_extract(value,'$.title'),'') || char(10) || coalesce(json_extract(value,'$.desc'),''), char(10)) FROM json_each(${urlPreview},'$.urlPreview') WHERE type='object'),'') ELSE '' END
 WHEN _contentType IN (1,2,3) THEN ''
 WHEN _contentType=7 THEN coalesce(${metaText(has, 'STK_MESSAGE')},'')
 WHEN _contentType=14 THEN coalesce(${jsonText(contentInfo, 'fileName')},${metaText(has, 'FILE_NAME', 'fileName')},'') || char(10) || coalesce(${text},'')
 WHEN _contentType=13 THEN coalesce(${metaText(has, 'displayName')},${text},'')
 WHEN _contentType=16 THEN coalesce(${metaText(has, 'officialName', 'albumName', 'serviceName', 'title')},'') || char(10) || coalesce(${metaText(has, 'text', 'desc')},'')
 WHEN _contentType IN (17,22) THEN ${CARD_FN}(${col('_contentMetadata', has)}) || char(10) || coalesce(${text},'')
 WHEN _contentType=15 THEN coalesce(${text},'') || char(10) || coalesce(${jsonText(location, 'address')},'') || char(10) || coalesce(${jsonText(location, 'title')},'')
 ELSE coalesce(${text},'')
END`;
}

export function urlSql(has: HasColumn): string {
  const text = col('_text', has);
  const urlPreview = col('_urlPreview', has);
  return `_contentType=0 AND ${plainKindSql(has)} AND (${text} LIKE '%http://%' OR ${text} LIKE '%https://%' OR (json_valid(${urlPreview}) AND EXISTS (SELECT 1 FROM json_each(${urlPreview},'$.urlPreview') WHERE type='object' AND (json_extract(value,'$.title')<>'' OR json_extract(value,'$.desc')<>''))))`;
}

export interface TypeClause {
  clause: string;
  params: unknown[];
}

export function typeFilter(name: string, has: HasColumn): TypeClause | null {
  switch (name) {
    case 'unsent':
      return { clause: unsentSql(has), params: [] };
    case 'event':
      return { clause: `${eventSql(has)} AND ${notUnsentSql(has)}`, params: [] };
    case 'notice':
    case 'type_18':
      return { clause: `_contentType=18 AND ${notUnsentSql(has)}`, params: [] };
    case 'url':
      return { clause: urlSql(has), params: [] };
  }
  const lookup = name === 'link' ? 'post' : name;
  let code = contentTypeCode(lookup);
  if (code === undefined) {
    const m = /^type_(\d+)$/.exec(name);
    if (!m) return null;
    code = Number(m[1]);
  }
  return { clause: `_contentType=? AND ${plainKindSql(has)}`, params: [code] };
}

function foldChar(cp: number): string {
  let c = cp;
  if (c >= 0xff01 && c <= 0xff5e) c -= 0xfee0;
  else if (c === 0x3000) c = 0x20;
  else if (c === 0x130) c = 0x69;
  return String.fromCodePoint(c).toLowerCase();
}

export function foldString(s: string): string {
  let out = '';
  for (const ch of s) out += foldChar(ch.codePointAt(0) ?? 0);
  return out;
}

export function searchTerms(query: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  const flush = (): void => {
    const s = goTrimSpace(cur);
    if (s) out.push(s);
    cur = '';
  };
  for (const ch of foldString(query)) {
    if (ch === '"' || ch === '“' || ch === '”') {
      flush();
      quoted = !quoted;
    } else if (!quoted && isGoSpace(ch)) {
      flush();
    } else {
      cur += ch;
    }
  }
  flush();
  return out;
}

function mentionSql(entry: string, has: HasColumn): string {
  const meta = col('_contentMetadata', has);
  return `${plainKindSql(has)} AND CASE WHEN ${meta} LIKE '%MENTION%' AND json_valid(${meta}) THEN
 CASE WHEN json_valid(json_extract(${meta},'$.MENTION')) THEN
  EXISTS (SELECT 1 FROM json_each(json_extract(${meta},'$.MENTION'),'$.MENTIONEES') WHERE type='object' AND (${entry})) END END`;
}

const MENTION_ALL = "CAST(json_extract(value,'$.A') AS INTEGER)=1";

export function mentionFilter(mids: readonly string[] | null, mine: boolean, has: HasColumn): TypeClause {
  if (mids === null) return { clause: mentionSql(MENTION_ALL, has), params: [] };
  const inList = `IN (${mids.map(() => '?').join(',')})`;
  const tagged = `json_extract(value,'$.M') ${inList}`;
  if (!mine) return { clause: mentionSql(tagged, has), params: [...mids] };
  return { clause: `${mentionSql(`${tagged} OR ${MENTION_ALL}`, has)} AND _from NOT ${inList}`, params: [...mids, ...mids] };
}

export const MATCH_FN = 'yobi_line_match';
const CARD_FN = 'yobi_line_card';

export function registerLineMatch(register: (name: string, fn: (...args: unknown[]) => unknown) => void): void {
  register(CARD_FN, (metadata: unknown) => cardWords(metadata == null ? '' : String(metadata)));
  register(MATCH_FN, (text: unknown, terms: unknown) => {
    const folded = foldString(text == null ? '' : String(text));
    for (const t of String(terms).split('\x1f')) {
      if (t && !folded.includes(t)) return 0;
    }
    return 1;
  });
}
