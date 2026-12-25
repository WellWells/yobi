import { clockMinutes, dayAndTime, taipeiClock } from '../../../rail/railTime';
import { genericContract } from '../toolContracts';
import type { ToolContract } from '../toolContracts';

const NOON = 12 * 60;

const TWELVE = /(?<![A-Za-z\d/.:-])12(?:00)?(?![\d/-]|\.\d|\s*[月號号日])/u;
const NOON_WORDS = /(?<!上)午|[昼晝]|(?<![二兩两三四五])十二(?![月號号日])|noon|midday|mid-day|lunch|정오|점심/iu;

function namesNoon(words: string): boolean {
  const text = words.normalize('NFKC');
  return TWELVE.test(text) || NOON_WORDS.test(text);
}

const DAYPART = '(?:(?:清晨|凌晨|早上|上午|中午|下午|傍晚|晚上|半夜|深夜)\\s*)?';
const HOUR = '(?:\\d{1,2}|[二兩两三四五]?十[一二三四五六七八九]?|[二兩两三四五六七八九]|(?<![快早晚慢多有十])一)';
const MINUTES = '(?:\\s*(?:半|[一三]刻|(?:\\d{1,2}|[一二三四五六七八九十]{1,3})\\s*分))?';
const NAMED_TIME = new RegExp(`${DAYPART}(?:(?<!\\d)(?:[01]?\\d|2[0-4])\\s*[:：]\\s*[0-5]\\d(?:\\s*[ap]\\.?m)?|${HOUR}\\s*(?:[點点]|[時时](?![間间候刻]))${MINUTES}|(?<![a-z\\d])\\d{1,2}\\s*[ap]\\.?m)`, 'iu');

const OTHER_DAY = /明(?:天(?![氣气])|日|早|晚)|[後后]天|(?:星期|[週周]|禮拜|礼拜)[一二三四五六日天]|(?<![a-z])(?:tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)(?![a-z])/iu;

const NAMED_DATE = /(?<![\d/:-])(?:(\d{4})\s*[-/年]\s*)?(\d{1,2})\s*([-/月])\s*(\d{1,2})(?![\d/:-]|\s*(?:[點点時时分班次位人天張张個个歲岁元]|[ap]\.?m))/giu;

function otherDayNamed(words: string): string | undefined {
  const today = taipeiClock(new Date()).date;
  for (const [written, year, month, separator, day] of words.normalize('NFKC').matchAll(NAMED_DATE)) {
    const isDate = Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31 && (separator !== '-' || year !== undefined || month.length === 2);
    if (isDate && `${year ?? today.slice(0, 4)}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` !== today) return written;
  }
  return OTHER_DAY.exec(words)?.[0];
}

const asAsked: NonNullable<ToolContract['readArgs']> = (args, ledger) => {
  const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
  const { date, time } = dayAndTime(text(args.date), text(args.time));
  const { time: _time, date: _date, ...others } = args;
  const rest = date ? { ...others, date } : others;
  const inventedNoon = time !== undefined && clockMinutes(time) === NOON && !namesNoon(ledger.userWords);
  const said = NAMED_TIME.exec(ledger.userWords.normalize('NFKC'))?.[0];
  const day = !date ? otherDayNamed(ledger.userWords) : undefined;
  const notes = [
    ...(inventedNoon ? [said
      ? `NOBODY SAID NOON: your "${time}" was left out. The user named a time ("${said}"): when that is the one asked about, call again with it. Without one this is from now (query_time), for another day the whole day.`
      : `NO TIME WAS ASKED: the user named none, so your "${time}" was left out. For today this is from now (query_time), for another day the whole day: answer that, never for noon.`] : []),
    ...(day ? [`NO DATE WAS SENT: the user's words name another day ("${day}"), and without a date the tool counts from today: "date" or "asked_for" in the result, or else query_time, says which day these trains are for. When another day was asked about, call again with its date; never give one day's trains as another's.`] : []),
  ];
  return notes.length > 0 ? { args: inventedNoon ? rest : args, note: notes.join('\n') } : null;
};

export const RAIL_CONTRACTS: Readonly<Record<string, ToolContract>> = Object.fromEntries(
  ['rail_trip', 'rail_train', 'metro_trip', 'metro_station'].map((name) => [name, {
    ...genericContract({ name, inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }),
    readArgs: asAsked,
  }]),
);

export const RAIL_NOTES = [
  'TAIWAN RAIL NOTES:',
  '- Train times, delays and fares come only from these tools, never from memory.',
  '- 火車 or 台鐵 alone means TRA: pass modes "tra"; 高鐵 alone means modes "thsr". Compare both only when neither is named or the user asks which.',
  '- A TRA-only plan is one ticket (its ticket.fare_ntd); never add up its legs. For "how much is the train", answer from tra_fares, every class.',
  '- Leave date and time out unless the user named them: the tools know Taipei\'s current time, so never guess one (12:00) or look up the clock another way. When the question is about now, state query_time from the result in the answer; otherwise say which day the trains are for.',
  '- A bare 4-digit number before a trip ("1016 左營到南港") is a date (October 16); a number with 次 or 車次 is a train. Ask only when both readings fit.',
  '- End with the official_links as Markdown links and say the operators\' own pages are authoritative; when live says data is unavailable or old, say so. "needs a TDX key" means the user has not set one: say that seats or notices are not shown; rail_train still gives one TRA train\'s live position.',
  '- 捷運, MRT, 輕軌, 機捷 and metro questions use the metro_ tools, even when a station shares a TRA name (鶯歌車站); rail_trip is only THSR and TRA. Two places → one metro_trip with both, which plans the transfers between lines and operators itself (大坪林 → 鶯歌車站 via 頂埔): never split it into legs or swap a leg for TRA; one station (下一班, 末班, 首班) → metro_station; who pays what (兒童, 學生, 敬老, 一日票, TPASS) → metro_tickets; a route map → metro_map; is there a metro / when does a line open (八德, 基隆, 新竹) → metro_station with the place, which answers not_open for lines not in service. Never state metro stations, fares, train times, opening dates or maps from memory.',
  '- Pass places exactly as the user wrote them, system words included (桃園綠線G07, 機捷台北車站, 景文科大): the tools know station names, typos, a few landmarks and every line not open yet. Only when a tool cannot place a landmark, pass the station nearest it.',
  '- Metro names: read_as means a typo was read; say which station you used. Close names: if one is plainly what the user meant (中山國忠 → 中山國中), use it and say so; otherwise ask. one_place_on = a transfer station: answer for the system the user means, or both. same_name_in_different_cities = ask which city. not_open = a line not in service: give its official status, never fares or times.',
  '- metro_trip totals are already added up (total_card_fare_ntd with the card discount off, total_concession_ntd per ticket kind); quote them, never add legs yourself. No departures means the operator publishes none for that time; say so instead of guessing.',
  '- A metro map is attached as a picture by itself: never write image Markdown; give the official page link.',
  '- metro_status: read recent_notices too — a typhoon or works notice for tomorrow matters even when today\'s line says normal; say what it changes from its excerpt (which trains, headways, hours) and link it. Only a single system\'s notices have excerpts: ask for that system to read one.',
].join('\n');
