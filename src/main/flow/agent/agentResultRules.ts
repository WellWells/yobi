import { appStoreAgentRules } from '../skills/appStore';
import { weatherAgentRules } from '../skills/weatherForecast';

export interface ResultScene {
  weatherDrawn: boolean;
  now: Date;
}

const two = (n: number): string => String(n).padStart(2, '0');

function localDay(at: Date): string {
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

const blank = (value: string | undefined): boolean => !value?.trim();

const NAMES_A_YEAR = /\d{4}/;

function almanacRules(request: Record<string, string>, fields: Record<string, string>): string {
  const named = !blank(request.date) || NAMES_A_YEAR.test(request.days ?? '');
  const searched = !blank(request.activity) || !blank(request.zodiac) || request.weekends === 'true';
  if (named || searched || blank(fields.date)) return '';
  const which = fields.count === '1' ? 'this is TODAY' : 'these days start from TODAY';
  return `NO DATE WAS GIVEN: ${which}, ${fields.date}. What is good or bad to do changes every day: if the user asks about another day, call almanac again with "date" and answer from that.`;
}

function weatherRules(request: Record<string, string>, fields: Record<string, string>, drawn: boolean): string {
  const rules = weatherAgentRules(fields, drawn);
  if (!rules || !fields.from || !blank(request.date)) return rules;
  return `NO DATE WAS GIVEN: these hours are of ${fields.from}, TODAY by the date of the user's computer. If the user asks about tomorrow or another day, call weather again with "date" and answer from that.\n${rules}`;
}

function airQualityRules(fields: Record<string, string>): string {
  if (blank(fields.aqi)) return '';
  return `This is the reading of ${fields.observedAt || 'this hour'}, not a forecast: never give it as the air of tomorrow, another day or a later hour. Asked about those, say this is the air now and that no forecast was read.`;
}

const STAMP = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) \(UTC([+-])(\d{1,2})(?::(\d{2}))?\)$/;

function localTimeOf(stamp: string): string {
  const read = STAMP.exec(stamp.trim());
  if (!read) return '';
  const [year, month, day, hour, minute] = read.slice(1, 6).map(Number);
  const offset = (Number(read[7]) * 60 + Number(read[8] ?? 0)) * (read[6] === '-' ? -1 : 1);
  const at = new Date(Date.UTC(year, month - 1, day, hour, minute - offset));
  return `${localDay(at)} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

function forexRules(fields: Record<string, string>, now: Date): string {
  const at = localTimeOf(fields.asOf ?? '');
  if (!at) return '';
  const day = at.startsWith(localDay(now)) ? ', which is today' : '';
  return `By the clock of the user's computer asOf is ${at}${day}: give that time, not the other zone's.`;
}

export function agentResultRules(tool: string, request: Record<string, string>, fields: Record<string, string>, scene: ResultScene): string {
  if (fields.isFailed === '1') return '';
  switch (tool) {
    case 'app_store': return appStoreAgentRules(fields);
    case 'weather': return weatherRules(request, fields, scene.weatherDrawn);
    case 'almanac': return almanacRules(request, fields);
    case 'air_quality': return airQualityRules(fields);
    case 'forex': return forexRules(fields, scene.now);
    default: return '';
  }
}
