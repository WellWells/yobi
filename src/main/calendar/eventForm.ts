import type { ActionForm, FormEdits, FormField, FormText } from '../../shared/actionForm';
import { editableValues } from '../../shared/actionForm';
import type { EventArgs } from './calendarArgs';
import { localMidnight } from './calendarFormat';
import type { EventTimes } from './eventIcs';
import { MAX_EVENT_SPAN_DAYS, eventTimesFrom, exactLocal, formatTimes, hasNoLength, isOneMoment, parseWhen } from './eventTime';
import type { ParsedWhen } from './eventTime';

export interface OriginalEvent {
  calendar: { id: string; name: string };
  version: string;
  title: string;
  times: EventTimes;
  location: string;
  description: string;
}

export interface WritableCalendar { id: string; name: string; account: string }

export interface EventValues {
  title: string;
  all_day: boolean;
  start: string;
  end: string;
  location: string;
  description: string;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const FIRST_HOUR = 9;

function plain(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n');
  return lines.trim() ? lines : '';
}

function timeValues(times: EventTimes): Pick<EventValues, 'all_day' | 'start' | 'end'> {
  return times.allDay ? formatTimes(times) : { all_day: false, start: exactLocal(times.start), end: exactLocal(times.end) };
}

function shownTime(value: string): string {
  return value.slice(0, 16);
}

function exactHint(value: string, before?: string): FormText | undefined {
  if (!value.includes('T')) return undefined;
  const clock = (time: string): string => `${time.slice(11, 16)}${time.slice(16, 19) || ':00'}`;
  const time = clock(value);
  if (before && shownTime(before) === shownTime(value) && clock(before) !== time) {
    return { key: 'agent.confirm.form.event.exactTimeChanged', vars: { time, before: clock(before) } };
  }
  return time.endsWith(':00') ? undefined : { key: 'agent.confirm.form.event.exactTime', vars: { time } };
}

export function originalValues(original: OriginalEvent): EventValues {
  return { title: original.title.trim(), ...timeValues(original.times), location: plain(original.location), description: plain(original.description) };
}

function timesFor(args: EventArgs, original?: OriginalEvent): EventTimes {
  if (original && args.start === undefined && args.end === undefined && args.all_day === undefined) return original.times;
  return eventTimesFrom({ start: args.start, end: args.end, allDay: args.all_day }, original?.times);
}

export function valuesFor(args: EventArgs, original?: OriginalEvent): EventValues {
  return {
    title: (args.title ?? original?.title ?? '').trim(),
    ...timeValues(timesFor(args, original)),
    location: plain(args.location ?? original?.location ?? ''),
    description: plain(args.description ?? original?.description ?? ''),
  };
}

export function changedArgs(original: EventValues, wanted: EventValues): EventArgs {
  const changed: EventArgs = {};
  if (wanted.title !== original.title) changed.title = wanted.title;
  if (wanted.all_day !== original.all_day) changed.all_day = wanted.all_day;
  const moved = wanted.all_day !== original.all_day || wanted.start !== original.start;
  if (moved) changed.start = wanted.start;
  if (moved || wanted.end !== original.end) changed.end = wanted.end;
  if (wanted.location !== original.location) changed.location = wanted.location;
  if (wanted.description !== original.description) changed.description = wanted.description;
  return changed;
}

function textType(value: string): 'text' | 'multiline' {
  return value.includes('\n') ? 'multiline' : 'text';
}

function eventFields(values: EventValues, editable: boolean, titleRequired: boolean, before?: EventValues): FormField[] {
  const startHint = exactHint(values.start, before?.start);
  const endHint: FormText | undefined = values.all_day ? { key: 'agent.confirm.form.event.lastDayIncluded' } : exactHint(values.end, before?.end);
  return [
    { key: 'title', type: textType(values.title), value: values.title, editable, ...(titleRequired ? { required: true } : {}) },
    { key: 'all_day', type: 'toggle', value: values.all_day, editable, ...(editable ? { live: true } : {}) },
    { key: 'start', type: 'datetime', value: shownTime(values.start), editable, ...(editable ? { required: true, live: true } : {}), ...(startHint ? { hint: startHint } : {}) },
    {
      key: 'end', type: 'datetime', value: shownTime(values.end), editable, ...(editable ? { required: true } : {}),
      ...(editable && !values.all_day && endHint ? { live: true } : {}),
      ...(endHint ? { hint: endHint } : {}),
    },
    { key: 'location', type: textType(values.location), value: values.location, editable },
    { key: 'description', type: 'multiline', value: values.description, editable },
  ];
}

function timeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function createForm(args: EventArgs, calendars: readonly WritableCalendar[], chosen: string): ActionForm {
  const accounts = new Set(calendars.map((item) => item.account));
  return {
    surface: 'event',
    rev: 0,
    fields: [
      ...eventFields(valuesFor(args), true, true),
      {
        key: 'calendar', type: 'choice', value: chosen, editable: true, required: true,
        options: calendars.map(({ id, name, account }) => ({ value: id, label: name, ...(accounts.size > 1 ? { detail: account } : {}) })),
      },
    ],
    timeZone: timeZone(),
  };
}

function existingForm(original: OriginalEvent, values: EventValues, editable: boolean): ActionForm {
  return {
    surface: 'event',
    rev: 0,
    version: original.version,
    fields: [
      ...eventFields(values, editable, editable && original.title.trim() !== '', originalValues(original)),
      { key: 'calendar', type: 'choice', value: original.calendar.id, editable: false, options: [{ value: original.calendar.id, label: original.calendar.name }] },
    ],
    timeZone: timeZone(),
  };
}

export function updateForm(args: EventArgs, original: OriginalEvent): ActionForm {
  const before = originalValues(original);
  return {
    ...existingForm(original, valuesFor(args, original), true),
    previous: { ...before, all_day: String(before.all_day), start: shownTime(before.start), end: shownTime(before.end) },
  };
}

export function deleteForm(original: OriginalEvent): ActionForm {
  return existingForm(original, originalValues(original), false);
}

type TimeKey = 'start' | 'end';
type FormErrors = Record<string, FormText>;

function text(value: FormEdits[string] | undefined): string {
  return typeof value === 'string' ? value : '';
}

function when(value: string, key: TimeKey): ParsedWhen | null {
  try {
    return parseWhen(value, key);
  } catch {
    return null;
  }
}

function onDay(day: Date, clock: Date): Date {
  if (localMidnight(day, 0).getTime() === localMidnight(clock, 0).getTime()) return clock;
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), clock.getHours(), clock.getMinutes());
}

function lastDay(start: ParsedWhen, end: ParsedWhen): Date {
  const day = localMidnight(end.date, 0);
  const atMidnight = !end.dateOnly && end.date.getTime() === day.getTime() && end.date > start.date;
  return atMidnight ? localMidnight(day, -1) : day;
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((localMidnight(to, 0).getTime() - localMidnight(from, 0).getTime()) / DAY_MS);
}

function editedTimes(edits: FormEdits, held: FormEdits, timed: EventTimes | undefined, own: EventTimes | undefined): { times: EventTimes } | { errors: FormErrors } {
  const allDay = edits.all_day === true;
  const given = (key: TimeKey): string => {
    const value = text(edits[key]);
    const shown = text(held[key]);
    return allDay && held.all_day !== true && value === shown.slice(0, 10) ? shown : value;
  };
  const errors: FormErrors = {};
  const read = (key: TimeKey): ParsedWhen | null => {
    const value = given(key);
    if (timed && held.all_day !== true && value === held[key]) return { date: timed[key], dateOnly: false };
    if (own && !own.allDay && value === shownTime(exactLocal(own[key]))) return { date: own[key], dateOnly: false };
    const parsed = when(value, key);
    if (!parsed) errors[key] = { key: 'agent.confirm.form.event.error.notADate' };
    else if (!allDay && !parsed.dateOnly && !isOneMoment(value)) errors[key] = { key: 'agent.confirm.form.event.error.clockChange' };
    return errors[key] ? null : parsed;
  };
  const start = read('start');
  const end = read('end');
  if (!start || !end) return { errors };

  const heldStart = when(text(held.start), 'start');
  const heldEnd = when(text(held.end), 'end');
  const movedAlone = given('start') !== held.start && given('end') === held.end && heldStart && heldEnd;
  const endDay = movedAlone
    ? localMidnight(start.date, daysBetween(heldStart.date, lastDay(heldStart, heldEnd)))
    : lastDay(start, end);

  const length = timed ? timed.end.getTime() - timed.start.getTime() : HOUR_MS;
  let from: Date;
  let to: Date;
  if (allDay) {
    from = localMidnight(start.date, 0);
    to = localMidnight(endDay, 1);
  } else {
    from = start.dateOnly ? onDay(start.date, timed?.start ?? new Date(2000, 0, 1, FIRST_HOUR)) : start.date;
    if (end.dateOnly) {
      to = onDay(endDay, timed?.end ?? new Date(from.getTime() + HOUR_MS));
      if (to <= from && daysBetween(from, endDay) === 0) to = new Date(from.getTime() + length);
    } else {
      to = movedAlone ? new Date(from.getTime() + length) : end.date;
    }
  }
  const stillNoLength = !allDay && hasNoLength(timed) && to.getTime() === from.getTime();
  if (to <= from && !stillNoLength) return { errors: { end: { key: allDay ? 'agent.confirm.form.event.error.lastDayBeforeFirst' : 'agent.confirm.form.event.error.endBeforeStart' } } };
  if (to.getTime() - from.getTime() > MAX_EVENT_SPAN_DAYS * DAY_MS) return { errors: { end: { key: 'agent.confirm.form.event.error.tooLong', vars: { days: String(MAX_EVENT_SPAN_DAYS) } } } };
  return { times: { start: from, end: to, allDay } };
}

export function timedHours(args: EventArgs, original?: OriginalEvent): EventTimes | undefined {
  return [timesFor(args, original), original?.times].find((times) => times && !times.allDay);
}

export function editedValues(edits: FormEdits, form: ActionForm, timed: EventTimes | undefined, original?: OriginalEvent): { values: EventValues; times: EventTimes } | { errors: FormErrors } {
  const held = editableValues(form);
  const shows = (allDay: boolean, start: string, end: string): boolean => edits.all_day === allDay && edits.start === shownTime(start) && edits.end === shownTime(end);
  const before = original && originalValues(original);
  let kept: EventTimes | undefined;
  if (timed && held.all_day !== true && shows(false, text(held.start), text(held.end))) kept = timed;
  else if (before && shows(before.all_day, before.start, before.end)) kept = original.times;
  const edited = kept ? { times: kept } : editedTimes(edits, held, timed, original?.times);
  if ('errors' in edited) return edited;
  return {
    times: edited.times,
    values: { title: text(edits.title).trim(), ...timeValues(edited.times), location: plain(text(edits.location)), description: plain(text(edits.description)) },
  };
}
