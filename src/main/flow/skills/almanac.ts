import { sendLog } from '../../helpers';
import { t } from '../../i18n';
import { FlowUserError } from '../userError';
import { clampIntField } from './numberField';
import { envelope } from './dataSources';
import { almanacActivityNames, almanacDays, almanacHour, solarFromLunar, solarSpanOfLunar } from '../../almanac/almanac';
import type { AlmanacDay, AlmanacHour, AlmanacScript, YmdDate } from '../../almanac/almanac';
import { toHant } from '../../almanac/almanacHant';
import { almanacWidget } from '../../almanac/almanacWidget';
import { ALMANAC_ACTIVITY_PRESETS, MAX_ALMANAC_DAYS, MAX_ALMANAC_FILTER_DAYS } from '../../../shared/almanac';
import {
  ALMANAC_BARE_YEAR, ALMANAC_DAY_COUNT, almanacSpanShape, gregorianSpan, parseYmdParts, ymdDayNumber,
} from '../../../shared/almanacSpan';
import { localToday } from '../../../shared/dateSpan';
import type { AlmanacWidget } from '../../../shared/widgets/almanac';
import { askerLocale, askerStrings } from '../../askerLanguage';

export interface AlmanacStepDeps {
  now: () => Date;
  script: AlmanacScript;
  strings: Record<string, string>;
  log: (line: string) => void;
  onWidget?: (widget: AlmanacWidget) => void;
}

export function almanacScriptFor(locale: string): AlmanacScript {
  return /^zh-(CN|SG|Hans)/i.test(locale.trim()) ? 'hans' : 'hant';
}

function localYmd(d: Date): YmdDate {
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

const parseYmd: (raw: string) => YmdDate | null = parseYmdParts;

function badDate(value: string): FlowUserError {
  return new FlowUserError('flow.error.almanacDate', { value }, `Not a date the almanac can read: "${value}"; "date" takes YYYY-MM-DD, a month "2027-03", a year "2027" or a span "2027-01-01 to 2027-03-31", and "days" a count`);
}

interface Span {
  start: YmdDate;
  days: number;
}

type LunarReading = { leap: boolean } | null;

const dayNumber: (d: YmdDate) => number = ymdDayNumber;
const DAY_COUNT = ALMANAC_DAY_COUNT;
const BARE_YEAR = ALMANAC_BARE_YEAR;

async function solarRangeFromLunar(from: YmdDate, to: YmdDate, leap: boolean): Promise<[YmdDate, YmdDate]> {
  const regular = (d: YmdDate) => solarFromLunar(d, false);
  if (!leap) return [await regular(from), await regular(to)];
  const asLeap = (d: YmdDate) => solarFromLunar(d, true).catch(() => null);
  const [leapFrom, leapTo] = [await asLeap(from), await asLeap(to)];
  if (!leapFrom && !leapTo) throw new RangeError('Neither end of the range is in a leap month');
  return [leapFrom ?? await regular(from), leapTo ?? await regular(to)];
}

async function parseSpan(raw: string, lunar: LunarReading): Promise<Span | null> {
  const shape = almanacSpanShape(raw);
  if (!shape) return null;
  if (!lunar) return gregorianSpan(shape);
  if (shape.kind === 'month') return solarSpanOfLunar(shape.year, shape.month, lunar.leap).catch(() => { throw badDate(raw); });
  if (shape.kind === 'year') return solarSpanOfLunar(shape.year, null, false).catch(() => { throw badDate(raw); });
  let from: YmdDate;
  let to: YmdDate;
  try {
    [from, to] = await solarRangeFromLunar(shape.from, shape.to, lunar.leap);
  } catch {
    throw badDate(raw);
  }
  return gregorianSpan({ kind: 'range', from, to });
}

async function resolveSpan(config: Record<string, string>, now: Date): Promise<{ start: YmdDate; days: number | null }> {
  const lunar: LunarReading = config.lunar === 'true' ? { leap: config.leap === 'true' } : null;
  const raw = (config.date ?? '').trim();
  const lower = raw.toLowerCase();
  const daysRaw = (config.days ?? '').trim();
  const count = BARE_YEAR.test(daysRaw) ? null : DAY_COUNT.exec(daysRaw);
  const daysSpan = daysRaw && !count ? await parseSpan(daysRaw, lunar) : null;
  if (daysRaw && !count && !daysSpan) throw badDate(daysRaw);
  const countDays = count ? Number(count[1]) : null;
  if (!raw || lower === 'today') return daysSpan ?? { start: localYmd(now), days: countDays };

  let day: YmdDate;
  if (lower === 'tomorrow') {
    day = localYmd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  } else {
    const ymd = parseYmd(raw);
    if (!ymd) {
      const span = await parseSpan(raw, lunar);
      if (!span) throw badDate(raw);
      return span;
    }
    try {
      day = lunar ? await solarFromLunar(ymd, lunar.leap) : ymd;
    } catch {
      throw badDate(raw);
    }
  }
  if (!daysSpan) return { start: day, days: countDays };
  const offset = dayNumber(day) - dayNumber(daysSpan.start);
  if (offset <= 0) return daysSpan;
  if (offset >= daysSpan.days) throw badDate(`${raw} + ${daysRaw}`);
  return { start: day, days: daysSpan.days - offset };
}

function join(items: string[], strings: Record<string, string>): string {
  return items.length ? items.join('、') : t(strings, 'almanac.none');
}

function dayTypeLabel(day: AlmanacDay, strings: Record<string, string>): string {
  const good = day.dayType === '黃道' || day.dayType === '黄道';
  return t(strings, good ? 'almanac.dayType.good' : 'almanac.dayType.bad', { god: day.dutyGod });
}

export function formatAlmanacDay(day: AlmanacDay, strings: Record<string, string>): string {
  const L = (key: string, value: string): string => `${t(strings, `almanac.label.${key}`)}：${value}`;
  const term = t(strings, 'almanac.termDay', { term: day.solarTerm, n: String(day.solarTermDay) });
  return [
    t(strings, 'almanac.heading', {
      date: day.date, weekday: day.weekday, lunar: day.lunar, year: day.lunarYear, zodiac: day.zodiac,
    }),
    [dayTypeLabel(day, strings), day.festival].filter(Boolean).join(' · '),
    L('yi', join(day.yi, strings)),
    L('ji', join(day.ji, strings)),
    L('goodHours', join(day.goodHours, strings)),
    `${L('clash', day.clash)}　${L('evilDirection', day.evilDirection)}`,
    L('officerMansion', `${day.officer} · ${day.mansion}`),
    `${L('joyGod', day.joyGod)}　${L('wealthGod', day.wealthGod)}`,
    L('nayin', day.nayin),
    L('luckyGods', join(day.luckyGods, strings)),
    L('unluckyGods', join(day.unluckyGods, strings)),
    L('pengzu', day.pengzu.join('；')),
    L('fetusGod', day.fetusGod),
    L('pillars', `${day.lunarYear} · ${day.monthPillar} · ${day.dayPillar}`),
    L('solarTerm', term),
  ].join('\n');
}

function compact(day: AlmanacDay): Record<string, unknown> {
  const { date, weekday, lunar, dayType, dutyGod, yi, ji, clash, solarTerm, solarTermDay, festival } = day;
  return { date, weekday, lunar, dayType, dutyGod, yi, ji, clash, solarTerm, solarTermDay, festival };
}

function compactLine(day: AlmanacDay, strings: Record<string, string>): string {
  const extra = [day.festival, day.solarTermDay === 1 ? day.solarTerm : ''].filter(Boolean).join(' ');
  return [
    `${day.date}（${day.weekday}）${day.lunar}${extra ? ` ${extra}` : ''}`,
    dayTypeLabel(day, strings),
    `${t(strings, 'almanac.label.yi')}：${join(day.yi, strings)}`,
    `${t(strings, 'almanac.label.ji')}：${join(day.ji, strings)}`,
    `${t(strings, 'almanac.label.clash')}：${day.clash}`,
  ].join(' | ');
}

export async function resolveActivity(raw: string, script: AlmanacScript): Promise<string> {
  const wanted = raw.trim();
  if (!wanted) return '';
  const names = await almanacActivityNames(script);
  const key = toHant(wanted.replace(/[「」『』"'\s]/g, ''));
  const byName = (name: string): string | undefined => names.find((n) => toHant(n) === name);
  const everyday = ACTIVITY_WORDS[key] ?? ACTIVITY_WORDS[everydayHant(key)];
  const hit = byName(key) ?? (everyday ? byName(everyday) : undefined) ?? oneSlipFrom(key, names);
  if (!hit) {
    const near = names.filter((n) => [...toHant(n)].some((ch) => key.includes(ch))).slice(0, 6);
    throw new FlowUserError(
      'flow.error.almanacActivity',
      { name: wanted },
      `"${wanted}" is not an almanac activity; ${near.length ? `close names: ${near.join(', ')}; ` : ''}common ones: 嫁娶 (wedding), 納采, 入宅, 移徙 (moving), 開市 (opening), 出行 (travel), 動土, 修造, 理髮`,
    );
  }
  return hit;
}

export const ACTIVITY_WORDS: Readonly<Record<string, string>> = {
  結婚: '嫁娶', 婚禮: '嫁娶', 成婚: '嫁娶', 娶親: '嫁娶', 出嫁: '嫁娶', 辦婚禮: '嫁娶', 婚嫁: '嫁娶',
  訂婚: '納采', 提親: '納采', 文定: '納采', 下聘: '納采',
  搬家: '移徙', 搬遷: '移徙', 遷居: '移徙', 搬新家: '入宅', 入厝: '入宅', 進新家: '入宅', 新居: '入宅',
  開店: '開市', 開業: '開市', 開幕: '開市', 開張: '開市', 開工: '開市',
  裝潢: '修造', 裝修: '修造', 整修: '修造', 翻修: '修造', 蓋房: '動土', 建房: '動土', 動工: '動土',
  旅行: '出行', 旅遊: '出行', 出遠門: '出行', 出國: '出行', 出差: '出行', 遠行: '出行',
  剪頭髮: '理髮', 剪髮: '理髮', 理頭髮: '理髮', 剃頭: '理髮',
  簽約: '立券', 買房: '置產', 下葬: '安葬', 出殯: '安葬', 祭拜: '祭祀', 拜拜: '祭祀', 求子: '求嗣',
  看病: '求醫', 就醫: '求醫', 動手術: '求醫',
};

const EVERYDAY_SIMPLIFIED = '礼办迁业装签约殡术';
const EVERYDAY_TRADITIONAL = '禮辦遷業裝簽約殯術';
const EVERYDAY_CHARS: ReadonlyMap<string, string> = new Map(
  [...EVERYDAY_SIMPLIFIED].map((ch, i) => [ch, [...EVERYDAY_TRADITIONAL][i]] as const),
);

function everydayHant(key: string): string {
  return [...key.replace(/頭發/g, '頭髮').replace(/剪發/g, '剪髮')].map((ch) => EVERYDAY_CHARS.get(ch) ?? ch).join('');
}

function oneSlipFrom(key: string, names: string[]): string | undefined {
  const chars = [...key];
  const close = names.filter((n) => {
    const other = [...toHant(n)];
    return other.length === chars.length && chars.length >= 2 && other.filter((ch, i) => ch !== chars[i]).length === 1;
  });
  return close.length === 1 ? close[0] : undefined;
}

const ZODIAC_SIGNS: Readonly<Record<string, string>> = {
  鼠: '鼠', 牛: '牛', 虎: '虎', 兔: '兔', 龍: '龍', 龙: '龍', 蛇: '蛇', 馬: '馬', 马: '馬',
  羊: '羊', 猴: '猴', 雞: '雞', 鸡: '雞', 狗: '狗', 豬: '豬', 猪: '豬',
};

function resolveZodiac(raw: string): string[] {
  const wanted = raw.trim();
  if (!wanted) return [];
  const signs = [...new Set([...wanted].map((ch) => ZODIAC_SIGNS[ch]).filter(Boolean))];
  if (signs.length === 0) {
    throw new FlowUserError('flow.error.almanacZodiac', { value: wanted }, `No zodiac sign in "${wanted}"; use 鼠 牛 虎 兔 龍 蛇 馬 羊 猴 雞 狗 豬`);
  }
  return signs;
}

function resolveTime(raw: string): { hour: number; minute: number } | null {
  const wanted = raw.trim();
  if (!wanted) return null;
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(wanted);
  const hour = m ? Number(m[1]) : NaN;
  const minute = m?.[2] ? Number(m[2]) : 0;
  if (!(hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59)) {
    throw new FlowUserError('flow.error.almanacTime', { value: wanted }, `Not a time of day: "${wanted}"; use HH:MM`);
  }
  return { hour, minute };
}

function brief(day: AlmanacDay): Record<string, unknown> {
  const { date, weekday, lunar, dayType, clash, festival } = day;
  return { date, weekday, lunar, dayType, clash, festival };
}

function briefLine(day: AlmanacDay, strings: Record<string, string>): string {
  return [`${day.date}（${day.weekday}）${day.lunar}${day.festival ? ` ${day.festival}` : ''}`, dayTypeLabel(day, strings), `${t(strings, 'almanac.label.clash')}：${day.clash}`].join(' | ');
}

function hourLines(hour: AlmanacHour, strings: Record<string, string>): string {
  return [
    `${t(strings, 'almanac.label.hour')}：${hour.time} ${hour.name}（${hour.pillar}）${hour.luck} · ${hour.dutyGod}`,
    `${t(strings, 'almanac.label.hourYiJi')}：${join(hour.yi, strings)} / ${join(hour.ji, strings)}`,
    `${t(strings, 'almanac.label.eightChar')}：${hour.eightChar}`,
  ].join('\n');
}

const isWeekend = (day: AlmanacDay): boolean => /[六日]$/.test(day.weekday);

function describeFilters(from: string, to: string, activity: string, zodiac: string[], weekends: boolean): string {
  return [
    `${from} to ${to}`,
    activity ? `${activity} listed under 宜 and not under 忌` : '',
    zodiac.length ? `days clashing ${zodiac.join('/')} already left out (a day's "clash" is the sign that day is bad for)` : '',
    weekends ? 'Saturdays and Sundays only' : '',
  ].filter(Boolean).join('; ');
}

const SIGN_IDS: Readonly<Record<string, string>> = {
  鼠: 'rat', 牛: 'ox', 虎: 'tiger', 兔: 'rabbit', 龍: 'dragon', 蛇: 'snake', 馬: 'horse', 羊: 'goat', 猴: 'monkey', 雞: 'rooster', 狗: 'dog', 豬: 'pig',
};

function searchedFor(activity: string, zodiac: string[], weekends: boolean, strings: Record<string, string>): string[] {
  const preset = ALMANAC_ACTIVITY_PRESETS.find(({ term }) => term === toHant(activity));
  return [
    ...(activity ? [preset ? t(strings, `flow.skill.almanac.activity.${preset.id}`) : activity] : []),
    ...zodiac.map((sign) => t(strings, 'widget.almanac.asked.noClash', { sign: t(strings, `flow.skill.almanac.sign.${SIGN_IDS[sign]}`) })),
    ...(weekends ? [t(strings, 'widget.almanac.asked.weekends')] : []),
  ];
}

async function drawDays(days: readonly AlmanacDay[], deps: AlmanacStepDeps, words?: string[]): Promise<void> {
  if (!deps.onWidget || days.length === 0) return;
  const dates = days.map(({ date }) => date);
  const today = localToday(deps.now());
  const open = dates.find((date) => date >= today) ?? dates[0];
  const widget = await almanacWidget(open, deps.script, dates, words && { d: dates, w: words });
  if (widget) deps.onWidget(widget);
}

export async function runAlmanacStep(config: Record<string, string>, deps: AlmanacStepDeps): Promise<string> {
  const span = await resolveSpan(config, deps.now());
  const start = span.start;
  const activity = await resolveActivity(config.activity ?? '', deps.script);
  const zodiac = resolveZodiac(config.zodiac ?? '');
  const weekends = config.weekends === 'true';
  const time = resolveTime(config.time ?? '');
  const filtered = Boolean(activity) || zodiac.length > 0 || weekends;
  const days = clampIntField(span.days, 1, 1, filtered ? MAX_ALMANAC_FILTER_DAYS : MAX_ALMANAC_DAYS);
  let list: AlmanacDay[];
  try {
    list = await almanacDays(start, days, deps.script);
  } catch {
    throw badDate((config.date ?? '').trim());
  }

  if (days === 1 && !filtered) {
    const [day] = list;
    const hour = time ? await almanacHour(start, time.hour, time.minute, deps.script) : null;
    deps.log(`📅 [Flow] Almanac: ${day.date}${hour ? ` ${hour.time}` : ''} = ${day.lunar}`);
    const text = formatAlmanacDay(day, deps.strings);
    if (!hour) await drawDays(list, deps);
    return envelope(JSON.stringify(hour ? { ...day, hour } : day), {
      text: hour ? `${text}\n${hourLines(hour, deps.strings)}` : text,
      date: day.date,
      lunar: day.lunar,
      dayType: day.dayType,
      yi: day.yi.join('、'),
      ji: day.ji.join('、'),
      ...(hour ? { eightChar: hour.eightChar } : {}),
      count: '1',
    });
  }

  if (!filtered) {
    deps.log(`📅 [Flow] Almanac: ${list[0].date} +${days}d`);
    await drawDays(list, deps, []);
    return envelope(JSON.stringify(list.map(compact)), {
      text: list.map((d) => compactLine(d, deps.strings)).join('\n'),
      date: list[0].date,
      lunar: list[0].lunar,
      count: String(list.length),
    });
  }

  const clashes = (d: AlmanacDay): boolean => zodiac.some((sign) => toHant(d.clash).includes(sign));
  const picked = list.filter((d) => (!activity || (d.yi.includes(activity) && !d.ji.includes(activity)))
    && !clashes(d) && (!weekends || isWeekend(d)));
  deps.log(`📅 [Flow] Almanac: ${list[0].date} +${days}d${activity ? ` "${activity}"` : ''}${zodiac.length ? ` not clashing ${zodiac.join('')}` : ''}${weekends ? ' weekends' : ''} → ${picked.length} day(s)`);
  await drawDays(picked, deps, searchedFor(activity, zodiac, weekends, deps.strings));
  return envelope(JSON.stringify(picked.map(brief)), {
    text: picked.map((d) => briefLine(d, deps.strings)).join('\n'),
    date: picked[0]?.date ?? '',
    lunar: picked[0]?.lunar ?? '',
    count: String(picked.length),
    filters: describeFilters(list[0].date, list[list.length - 1].date, activity, zodiac, weekends),
  });
}

export function execAlmanac(config: Record<string, string>, onWidget?: AlmanacStepDeps['onWidget']): Promise<string> {
  return runAlmanacStep(config, {
    now: () => new Date(),
    script: almanacScriptFor(askerLocale() ?? ''),
    strings: askerStrings(),
    log: sendLog,
    onWidget,
  });
}
