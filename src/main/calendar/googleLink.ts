import { clipLine } from '../../shared/textBudget';
import type { EventArgs } from './calendarArgs';
import { localDateLabel } from './calendarFormat';
import type { EventTimes } from './eventIcs';
import { CalendarArgumentError, assertOneMoment, eventTimesFrom, formatTimes } from './eventTime';

const FORM_PAGE = 'https://calendar.google.com/calendar/render';

const FIELD_MAX_CHARS = 100;

function formDates({ start, end, allDay }: EventTimes): string {
  const at = (date: Date): string => (allDay
    ? localDateLabel(date).replaceAll('-', '')
    : date.toISOString().replace(/[-:]|\.\d{3}/g, ''));
  return `${at(start)}/${at(end)}`;
}

export function googleCalendarLink(args: EventArgs) {
  const title = clipLine(args.title ?? '', FIELD_MAX_CHARS);
  if (!title) throw new CalendarArgumentError('title is required');
  const times = eventTimesFrom({ start: args.start, end: args.end, allDay: args.all_day });
  if (!times.allDay) {
    assertOneMoment(args.start ?? '', 'start');
    assertOneMoment(args.end ?? '', 'end');
  }
  const location = clipLine(args.location ?? '', FIELD_MAX_CHARS);
  const query = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: formDates(times) });
  if (location) query.set('location', location);
  return {
    link: `${FORM_PAGE}?${query}`,
    title,
    ...formatTimes(times),
    ...(location ? { location } : {}),
    note: 'NOT ADDED YET: the event is in Google Calendar only after the user opens the link and presses Save there. Give them the link exactly as it is, and say that.',
  };
}
