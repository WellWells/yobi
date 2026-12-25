import { NO_CHANGE_MARK } from './templatePrompts';

export const FX_LOOKUP_CODE = [
  "const raw = (vars['var.fxPairs'] || '');",
  'const NL = String.fromCharCode(10);',
  'const cache = {};',
  'const ratesFor = async (b) => {',
  '  if (!(b in cache)) {',
  "    try { const r = await fetch('https://open.er-api.com/v6/latest/' + b); const j = await r.json(); cache[b] = (j && j.rates) || {}; }",
  '    catch (e) { cache[b] = {}; }',
  '  }',
  '  return cache[b];',
  '};',
  'const out = [];',
  'for (const line of raw.split(NL).map((s) => s.trim()).filter(Boolean)) {',
  '  const parts = line.split(/[^A-Za-z]+/).filter(Boolean);',
  '  if (parts.length < 2) continue;',
  '  const base = parts[0].toUpperCase();',
  '  const target = parts[1].toUpperCase();',
  '  const rate = (await ratesFor(base))[target];',
  "  out.push(typeof rate === 'number' ? ('1 ' + base + ' = ' + Number(rate.toFixed(4)) + ' ' + target) : (base + ' -> ' + target + ': N/A'));",
  '}',
  'return out.join(NL);',
].join('\n');

const MD_TOKEN_SCAN = [
  "const mdRaw = String(vars['input'] || '');",
  'const mdWs = [String.fromCharCode(32), String.fromCharCode(10), String.fromCharCode(9), String.fromCharCode(13)];',
  'let mdStart = 0;',
  'while (mdStart < mdRaw.length && mdWs.indexOf(mdRaw[mdStart]) >= 0) mdStart++;',
  'let mdEnd = mdStart;',
  'while (mdEnd < mdRaw.length && mdWs.indexOf(mdRaw[mdEnd]) < 0) mdEnd++;',
  'const mdFirst = mdRaw.slice(mdStart, mdEnd).toLowerCase();',
  "const mdFlat = mdFirst.split('').filter(function (c) { return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9'); }).join('');",
  "const mdZip = mdFlat.indexOf('zip') === 0;",
  'const mdBase = mdZip ? mdFlat.slice(3) : mdFlat;',
  "const mdIsLink = mdFlat === mdFirst && (mdBase === 'text' || mdBase === 'link' || mdBase === 'url');",
  "const mdIsFormat = mdIsLink || mdBase === 'pdf' || mdBase === 'png' || mdBase === 'webp' || (mdZip && mdBase === '');",
].join('\n');

export const MD_FORMAT_CODE = [
  MD_TOKEN_SCAN,
  "if (!mdIsFormat) return 'pdf';",
  "if (mdIsLink) return 'text';",
  "if (mdBase === '') return 'zippdf';",
  "return mdZip ? ('zip' + mdBase) : mdBase;",
].join('\n');

export const MD_BODY_CODE = [
  MD_TOKEN_SCAN,
  'if (!mdIsFormat) return mdRaw;',
  'let mdRest = mdEnd;',
  'while (mdRest < mdRaw.length && mdWs.indexOf(mdRaw[mdRest]) >= 0) mdRest++;',
  'return mdRaw.slice(mdRest);',
].join('\n');

export const FOREX_GATE_CODE = [
  'const rate = parseFloat("{{forex_1.rate}}");',
  'const target = parseFloat("{{var.targetPrice}}");',
  'const risingAlert = "{{var.direction}}" === "above";',
  'if (!isFinite(rate) || !isFinite(target)) return "";',
  'return (risingAlert ? rate >= target : rate <= target) ? "hit {{var.baseCurrency}} {{var.targetCurrency}} {{var.direction}} {{var.targetPrice}}" : "";',
].join('\n');

export function pageChangeGateCode(failedText: string): string {
  return [
    "if (String(vars['llm_1.isFailed'] || '') === '1') {",
    `  return String(vars['changed_1.isFirstRun'] || '') === '1' ? '' : ${JSON.stringify(failedText)};`,
    '}',
    "const reply = String(vars['llm_1'] || '').trim();",
    `return reply.replace(/[^A-Za-z]/g, '').toUpperCase() === ${JSON.stringify(NO_CHANGE_MARK.replace(/[^A-Za-z]/g, ''))} ? '' : reply;`,
  ].join('\n');
}
