import { FlowUserError } from '../userError';
import { addDays, dateAtOffset, weekdayOf } from './dateSpan';
import {
  FORECAST_AHEAD_DAYS, FORECAST_MAX_SPAN_DAYS, FORECAST_PAST_DAYS, readForecastWindow, type ForecastRequest,
} from '../../../shared/lookupDateWindows';
import { offsetFromZone, utcOffsetLabel } from './quoteTime';
import { dominantCode } from '../../../shared/weatherCodes';
import { daySpans, readWeatherChart, type TurnWeatherChart, type WeatherRow } from '../../../shared/weatherChart';
import type { CwaDay, CwaForecast, CwaHour } from './cwaForecast';

const WMO_CODE_TEXT: Record<number, string> = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Depositing rime fog',
  51: 'Light drizzle', 53: 'Moderate drizzle', 55: 'Dense drizzle',
  56: 'Light freezing drizzle', 57: 'Dense freezing drizzle',
  61: 'Slight rain', 63: 'Moderate rain', 65: 'Heavy rain',
  66: 'Light freezing rain', 67: 'Heavy freezing rain', 68: 'Rain or snow',
  71: 'Slight snow', 73: 'Moderate snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Slight rain showers', 81: 'Moderate rain showers', 82: 'Violent rain showers',
  85: 'Slight snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with slight hail', 99: 'Thunderstorm with heavy hail',
};

export function wmoText(code: number): string {
  return WMO_CODE_TEXT[code] ?? `code ${code}`;
}

export { dominantCode, severityOf } from '../../../shared/weatherCodes';

export { FORECAST_AHEAD_DAYS, FORECAST_MAX_SPAN_DAYS, FORECAST_PAST_DAYS, type ForecastRequest };

function badDate(value: string): FlowUserError {
  return new FlowUserError(
    'flow.error.weatherDate', { value },
    `Weather cannot read the date "${value}". Use YYYY-MM-DD, today, tomorrow, +N, or A..B for up to ${FORECAST_MAX_SPAN_DAYS} days.`,
  );
}

function badHours(value: string): FlowUserError {
  return new FlowUserError(
    'flow.error.weatherHours', { value },
    `Weather cannot read the hours "${value}". Use a range such as 13-18 (0-23).`,
  );
}

export function readForecastRequest(config: Record<string, string>, now: Date): ForecastRequest | null {
  const window = readForecastWindow(config, now);
  if (window.ok) return window.request;
  if (window.reason !== 'range') throw window.reason === 'hours' ? badHours(window.value) : badDate(window.value);
  const { value, first, last } = window;
  throw new FlowUserError(
    'flow.error.weatherRange', { value, first, last },
    `Weather has data from ${first} to ${last}; "${value}" is outside that range.`,
  );
}

export function forecastUrl(latitude: number, longitude: number, req: ForecastRequest, imperial: boolean): string {
  return `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}`
    + '&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m'
    + `&timezone=auto&timeformat=unixtime&start_date=${req.fetchFrom}&end_date=${req.fetchTo}`
    + `&temperature_unit=${imperial ? 'fahrenheit' : 'celsius'}&wind_speed_unit=${imperial ? 'mph' : 'kmh'}`
    + `&precipitation_unit=${imperial ? 'inch' : 'mm'}`;
}

export interface HourlyForecast {
  timezone?: string;
  utc_offset_seconds?: number;
  hourly_units?: Record<string, string>;
  hourly?: {
    time?: number[];
    temperature_2m?: Array<number | null>;
    apparent_temperature?: Array<number | null>;
    precipitation_probability?: Array<number | null>;
    precipitation?: Array<number | null>;
    weather_code?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
    wind_gusts_10m?: Array<number | null>;
  };
}

interface Hour {
  date: string; hour: number; offset: number;
  temp: number | null; feels: number | null; rain: number | null; precip: number | null;
  code: number | null; wind: number | null; gust: number | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round = (v: number | null, places = 0): number | null => (v === null ? null : Number(v.toFixed(places)));

function present(values: Array<number | null>): number[] {
  return values.filter((v): v is number => v !== null);
}

function maxOf(values: Array<number | null>): number | null {
  const xs = present(values);
  return xs.length ? Math.max(...xs) : null;
}

function minOf(values: Array<number | null>): number | null {
  const xs = present(values);
  return xs.length ? Math.min(...xs) : null;
}

const DAYTIME = [6, 17] as const;

function scaleTo(hours: readonly Hour[], range: { high: number; low: number }): (temp: number, hour: number) => number {
  const [low, high] = [minOf(hours.map((h) => h.temp)) ?? 0, maxOf(hours.map((h) => h.temp)) ?? 0];
  const [first, last] = [hours[0]?.hour ?? 0, hours.at(-1)?.hour ?? 0];
  if (high === low) return (_, hour) => (last === first ? range.low : range.high - ((range.high - range.low) * (hour - first)) / (last - first));
  const scale = (range.high - range.low) / (high - low);
  return (temp) => range.low + (temp - low) * scale;
}

function fitDay(hours: readonly Hour[], day: CwaDay, before: CwaDay | undefined): Hour[] {
  const [first, last] = DAYTIME;
  const small = scaleTo(hours, day);
  const daytime = scaleTo(hours.filter((h) => h.hour >= first && h.hour <= last), day.day);
  const evening = scaleTo(hours.filter((h) => h.hour > last), day.night);
  return hours.map((h) => {
    const [fit, code] = h.hour < first ? [small, before?.night.code] : h.hour <= last ? [daytime, day.day.code] : [evening, day.night.code];
    const temp = h.temp === null ? null : fit(h.temp, h.hour);
    return {
      ...h, temp, feels: temp === null || h.feels === null || h.temp === null ? null : h.feels + temp - h.temp,
      code: code ?? h.code,
    };
  });
}

interface LaidForecast {
  hours: Hour[];
  modelChance: string[];
  modelOnly: string[];
  unlisted: string[];
}

function withOfficial(hours: readonly Hour[], cwa: CwaForecast, req: ForecastRequest, now: { date: string; hour: number }): LaidForecast {
  const laid: LaidForecast = { hours: [], modelChance: [], modelOnly: [], unlisted: [] };
  const official = (h: { date: string; hour: number }): CwaHour | undefined => cwa.hours.get(`${h.date} ${String(h.hour).padStart(2, '0')}`);
  for (const date of new Set(hours.map((h) => h.date))) {
    const day = hours.filter((h) => h.date === date);
    const clearPassed = (h: Hour): Hour => (date === now.date && h.hour < now.hour ? { ...h, rain: null, code: req.endHour < now.hour ? h.code : null } : h);
    const isAsked = date >= req.from && date <= req.to;
    const range = date < now.date || (date === now.date && cwa.hours.size > 0) ? undefined : cwa.days.get(date);
    if (date >= now.date && official({ date, hour: req.endHour })) {
      if (isAsked && day.some((h) => h.hour >= req.startHour && h.hour <= req.endHour && !official(h))) laid.unlisted.push(date);
      laid.hours.push(...day.map((h) => {
        const said = official(h);
        if (!said) return { ...h, rain: null, code: null };
        return { ...h, temp: said.temp, feels: said.feels ?? h.feels, rain: said.chance, code: said.code ?? h.code, wind: said.wind ?? h.wind };
      }).map(clearPassed));
    } else {
      if (isAsked) (range ? laid.modelChance : laid.modelOnly).push(date);
      laid.hours.push(...(range ? fitDay(day, range, cwa.days.get(addDays(date, -1))) : day).map(clearPassed));
    }
  }
  return laid;
}

function hoursOf(data: HourlyForecast): Hour[] {
  const h = data.hourly ?? {};
  const zone = data.timezone ?? '';
  const fallback = data.utc_offset_seconds ?? 0;
  const hours: Hour[] = [];
  (h.time ?? []).forEach((ts, i) => {
    if (typeof ts !== 'number') return;
    const offset = (zone ? offsetFromZone(zone, ts) : null) ?? fallback;
    const local = new Date((ts + offset) * 1_000).toISOString();
    const date = local.slice(0, 10);
    const hour = Number(local.slice(11, 13));
    hours.push({
      date, hour, offset,
      temp: num(h.temperature_2m?.[i]), feels: num(h.apparent_temperature?.[i]),
      rain: num(h.precipitation_probability?.[i]), precip: num(h.precipitation?.[i]),
      code: num(h.weather_code?.[i]), wind: num(h.wind_speed_10m?.[i]), gust: num(h.wind_gusts_10m?.[i]),
    });
  });
  return hours;
}

export const ROW_STEPS = [1, 2, 3, 6] as const;

export function rowStep(hours: Array<{ hour: number }>, startHour: number, days: number): number {
  const maxRows = days <= 7 ? 48 : 24;
  return ROW_STEPS.find((step) => hours.filter((h) => (h.hour - startHour) % step === 0).length <= maxRows) ?? 0;
}

const DAY_COLS = ['date', 'weekday', 'kind', 'condition', 'high', 'low', 'feelsHigh', 'feelsLow', 'rainChanceMax', 'precipTotal', 'wetHours', 'windMax', 'gustMax'];
const HOUR_COLS = ['hour', 'temp', 'feelsLike', 'rainChance', 'precip', 'wind', 'gust', 'code'];

const AMOUNT_COLS: ReadonlySet<string> = new Set(['precipTotal', 'wetHours', 'precip']);

export interface ForecastContext {
  displayName: string;
  imperial: boolean;
  nowSec: number;
  cwa?: CwaForecast | null;
}

const CWA_NAME = 'Central Weather Administration (Taiwan)';

function chartOf(hours: readonly Hour[], ctx: ForecastContext, modelDays: readonly string[] | null): TurnWeatherChart | null {
  return readWeatherChart({
    v: 1, n: ctx.displayName.slice(0, 120), u: ctx.imperial ? '°F' : '°C', p: ctx.imperial ? 'inch' : 'mm',
    h: hours.map((h): WeatherRow => [Number(h.date.replaceAll('-', '')), h.hour, h.temp, h.rain, h.precip, h.code]),
    ...(modelDays ? { s: 'cwa', o: modelDays.map((date) => Number(date.replaceAll('-', ''))) } : {}),
  });
}

function rainByDay(hours: readonly Hour[], places: number): Record<string, number> {
  const days: Record<string, number> = {};
  for (const h of hours) if (h.precip !== null) days[h.date] = (days[h.date] ?? 0) + h.precip;
  return Object.fromEntries(Object.entries(days).map(([date, amount]) => [date, Number(amount.toFixed(places))]));
}

export function weatherAgentRules(fields: Record<string, string>, drawn: boolean): string {
  if (fields.isFailed === '1') return '';
  if (!fields.from) return 'OUTPUT RULES (critical): these figures are of this moment and of TODAY only. For tomorrow, another day, the week or the hours of today, call weather again with "date"; never give these as another day\'s. "condition" is the sky at this moment, not what the day will be like: for that, call it with "date":"today".';
  return [
    'OUTPUT RULES (critical): asked about rain, the first sentence says whether to take an umbrella and around when; otherwise it says what the day or days will be like.',
    ...(drawn ? ['A chart above the answer already shows the temperature and chance of rain of every hour and day: do not list them again, unless asked to. Add in a sentence or two only what it does not say: the days that stand out, a sharp change, strong gusts, how it feels.'] : []),
    ...(fields.from === fields.to && fields.rainChance ? [`The highest chance of rain in these hours is ${fields.rainChance}%: a chance or a range you give ends there.`] : []),
    'Write the conditions in the answer\'s language, without the English beside them.',
  ].join(' ');
}

export function forecastResult(data: HourlyForecast, req: ForecastRequest, ctx: ForecastContext): { output: string; subVars: Record<string, string>; chart: TurnWeatherChart | null } | null {
  const zone = data.timezone ?? 'GMT';
  const placeOffset = (zone ? offsetFromZone(zone, ctx.nowSec) : null) ?? data.utc_offset_seconds ?? 0;
  const placeToday = dateAtOffset(ctx.nowSec, placeOffset);
  const modelled = hoursOf(data);
  const asked = (h: Hour): boolean => h.date >= req.from && h.date <= req.to && h.hour >= req.startHour && h.hour <= req.endHour;
  const laid = ctx.cwa ? withOfficial(modelled, ctx.cwa, req, { date: placeToday, hour: Math.floor((ctx.nowSec + placeOffset) / 3_600) % 24 }) : null;
  const inRequest = (laid?.hours ?? modelled).filter(asked);
  const official = laid && inRequest.some((h) => !laid.modelOnly.includes(h.date)) ? laid : null;
  const hours = official ? inRequest.map((h) => ({ ...h, precip: null })) : inRequest;
  if (hours.length === 0) return null;
  const precipPlaces = ctx.imperial ? 2 : 1;
  const dates = [...new Set(hours.map((h) => h.date))];
  const days = dates.map((date) => {
    const day = hours.filter((h) => h.date === date);
    const precip = present(day.map((h) => h.precip));
    const code = dominantCode(day.map((h) => h.code));
    return [
      date, weekdayOf(date), date < placeToday ? 'past' : date === placeToday ? 'today' : 'forecast',
      code === null ? null : wmoText(code),
      round(maxOf(day.map((h) => h.temp)), 1), round(minOf(day.map((h) => h.temp)), 1),
      round(maxOf(day.map((h) => h.feels)), 1), round(minOf(day.map((h) => h.feels)), 1),
      maxOf(day.map((h) => h.rain)),
      precip.length ? round(precip.reduce((a, b) => a + b, 0), precipPlaces) : null,
      precip.length ? precip.filter((p) => p > 0).length : null,
      round(maxOf(day.map((h) => h.wind))), round(maxOf(day.map((h) => h.gust))),
    ] as const;
  });
  const step = rowStep(hours, req.startHour, dates.length);
  const hourly: Record<string, unknown[]> = {};
  const codes: Record<string, string> = {};
  if (step > 0) {
    for (const h of hours) {
      if ((h.hour - req.startHour) % step !== 0) continue;
      (hourly[h.date] ??= []).push([h.hour, round(h.temp), round(h.feels), h.rain, round(h.precip, precipPlaces), round(h.wind), round(h.gust), h.code]);
      if (h.code !== null) codes[String(h.code)] = wmoText(h.code);
    }
  }
  const offsets = [...new Set(hours.map((h) => h.offset))].map(utcOffsetLabel);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const tempUnit = data.hourly_units?.temperature_2m ?? (ctx.imperial ? '°F' : '°C');
  const json: Record<string, unknown> = {
    location: ctx.displayName,
    source: 'Open-Meteo',
    timezone: `${zone} (${offsets.join('/')})`,
    from: dates[0],
    to: dates[dates.length - 1],
    hours: `${pad(req.startHour)}-${pad(req.endHour)}`,
    units: { temp: tempUnit, precip: ctx.imperial ? 'inch' : 'mm', wind: ctx.imperial ? 'mph' : 'km/h' },
    dayCols: DAY_COLS,
    days,
    step: step > 0 ? `${step}h` : 'none',
    hourCols: HOUR_COLS,
    hourly,
    codes,
  };
  const amounts = official ? rainByDay(modelled.filter(asked), precipPlaces) : {};
  if (official) {
    const { modelChance, modelOnly, unlisted } = official;
    const span = (of: string[]): string => daySpans(of).map(([from, to]) => (from === to ? from : `${from}..${to}`)).join(' and ');
    json.source = [
      `${CWA_NAME}; from Open-Meteo: gusts`,
      ...(unlisted.length > 0 ? [`the hours of ${span(unlisted)} the CWA does not list (today's are past)`] : []),
      ...(modelChance.length > 0 ? [`rain chances and the hours within a day for ${span(modelChance)}`] : []),
      ...(modelOnly.length > 0 ? [`everything for ${span(modelOnly)}`] : []),
    ].join(', ');
    json.modelRainTotal = amounts;
    json.days = days.map((row) => row.filter((_, i) => !AMOUNT_COLS.has(DAY_COLS[i])));
    json.dayCols = DAY_COLS.filter((col) => !AMOUNT_COLS.has(col));
    json.hourCols = HOUR_COLS.filter((col) => !AMOUNT_COLS.has(col));
    json.hourly = Object.fromEntries(Object.entries(hourly).map(([date, rows]) => [date, rows.map((row) => (row as unknown[]).filter((_, i) => !AMOUNT_COLS.has(HOUR_COLS[i])))]));
    json.notes = 'The CWA gives no amounts of rain. modelRainTotal is another model\'s guess per day, for a question about how much only; it does not change whether it will rain.';
  }
  if (step === 0) json.hint = 'span too long for hourly rows; ask for 7 days or fewer';
  if (days.some((d) => d[2] === 'past')) json.past = 'model data, not station records';
  const first = days[0];
  const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
  return {
    chart: chartOf(hours, ctx, official ? [...official.unlisted, ...official.modelChance, ...official.modelOnly].sort() : null),
    output: JSON.stringify(json),
    subVars: {
      location: ctx.displayName,
      timezone: String(json.timezone),
      from: String(json.from),
      to: String(json.to),
      unit: tempUnit,
      high: str(first[4]),
      low: str(first[5]),
      rainChance: str(first[8]),
      condition: str(first[3]),
      precipitation: str(official ? amounts[first[0]] : first[9]),
      isFailed: '0',
    },
  };
}
