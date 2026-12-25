import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { createToolServer, type ToolServer } from '../mcp/inProcessServer';
import { ALSO_NAMED } from '../mcp/schemaAliases';
import { EVENTS_LIMIT_DEFAULT, EVENTS_LIMIT_MAX, eventArgs, optionalCount, optionalString } from './calendarArgs';
import type { CalendarService } from './calendarService';
import { CalendarArgumentError } from './eventTime';
import { googleCalendarLink } from './googleLink';

export const CALENDAR_SERVER_NAME = 'calendar';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

const WHEN = 'YYYY-MM-DD for a whole day, or YYYY-MM-DDTHH:MM in the user\'s local time';
const CALENDAR = { type: 'string', description: 'A calendar by name or id from calendar_list', [ALSO_NAMED]: ['calendar_id', 'calendar_name'] };
const EVENT_ID = { type: 'string', description: 'An event_id from calendar_events' } as const;

const EVENT_FIELDS = {
  title: { type: 'string', description: 'What the event is, in the user\'s words', [ALSO_NAMED]: ['summary', 'name', 'subject'] },
  start: { type: 'string', description: `Start: ${WHEN}`, [ALSO_NAMED]: ['start_time', 'start_date'] },
  end: { type: 'string', description: 'End, same form; for a whole-day event its last day. Leave out for one hour (one day when all_day)', [ALSO_NAMED]: ['end_time', 'end_date'] },
  all_day: { type: 'boolean', description: 'A whole-day event; implied when start is a date' },
  location: { type: 'string', description: 'Where, only when the user said', [ALSO_NAMED]: ['place'] },
  description: { type: 'string', description: 'Notes, only when the user gave any', [ALSO_NAMED]: ['notes', 'note'] },
};

const { description: _notes, ...LINK_FIELDS } = EVENT_FIELDS;

export const CALENDAR_TOOLS: Tool[] = [
  {
    name: 'calendar_list',
    description: "The user's calendars: name, id, host (the service it is at), account and whether events can be added there. Subscribed .ics calendars are read only.",
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List calendars', ...READ_ONLY },
  },
  {
    name: 'calendar_events',
    description: `Events in a date range, from every calendar unless one is named; earliest first. from/to: ${WHEN}; to as a date includes that whole day. Leave both out for the next 7 days. Returns event_id (needed to change or delete), title, start, end, location; "repeating" and "meeting" events cannot be changed here.`,
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string' },
        to: { type: 'string' },
        calendar: CALENDAR,
        query: { type: 'string', description: 'Words to find in title, location or notes' },
        limit: { type: 'number', description: `Default ${EVENTS_LIMIT_DEFAULT}, at most ${EVENTS_LIMIT_MAX}` },
      },
    },
    annotations: { title: 'Read events', ...READ_ONLY },
  },
  {
    name: 'calendar_create_event',
    description: 'Add one event (not repeating, no invitees) to a writable calendar; for Google Calendar use calendar_google_link. With several writable calendars, name one.',
    inputSchema: { type: 'object', properties: { calendar: CALENDAR, ...EVENT_FIELDS }, required: ['title', 'start'] },
    annotations: { title: 'Add event', ...WRITES },
  },
  {
    name: 'calendar_google_link',
    description: 'A link that opens Google Calendar with one event filled in for the user to save: for when they name Google Calendar, or no calendar can be written to. Nothing is added until they open the link and press Save there: say so when giving it. Not after calendar_create_event failed or got no answer, unless it said that no calendar can be written to: the event may be there already, and this would make a second one. Takes no notes, repeats or invitees.',
    inputSchema: { type: 'object', properties: LINK_FIELDS, required: ['title', 'start'] },
    annotations: { title: 'Make a Google Calendar link', ...READ_ONLY },
  },
  {
    name: 'calendar_update_event',
    description: 'Change one event: give only what changes. A new start without an end keeps its length.',
    inputSchema: { type: 'object', properties: { event_id: EVENT_ID, ...EVENT_FIELDS }, required: ['event_id'] },
    annotations: { title: 'Change event', ...WRITES },
  },
  {
    name: 'calendar_delete_event',
    description: 'Delete one event.',
    inputSchema: { type: 'object', properties: { event_id: EVENT_ID }, required: ['event_id'] },
    annotations: { title: 'Delete event', ...WRITES, destructiveHint: true },
  },
];

async function dispatch(service: CalendarService, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  switch (name) {
    case 'calendar_list': return service.list();
    case 'calendar_events':
      return service.events({
        from: optionalString(args, 'from') || undefined,
        to: optionalString(args, 'to') || undefined,
        calendar: optionalString(args, 'calendar'),
        query: optionalString(args, 'query'),
        limit: optionalCount(args, 'limit'),
      }, signal);
    case 'calendar_create_event': return service.create({ ...eventArgs(args), calendar: optionalString(args, 'calendar') }, signal);
    case 'calendar_google_link': return googleCalendarLink(eventArgs(args));
    case 'calendar_update_event': return service.update({ ...eventArgs(args), event_id: optionalString(args, 'event_id') }, signal);
    case 'calendar_delete_event': return service.remove({ event_id: optionalString(args, 'event_id') }, signal);
    default: throw new CalendarArgumentError(`Unknown tool: ${name}`);
  }
}

export function createCalendarMcpServer(service: CalendarService): ToolServer {
  return createToolServer({
    name: CALENDAR_SERVER_NAME,
    tools: CALENDAR_TOOLS,
    dispatch: (name, args, signal) => dispatch(service, name, args, signal),
  });
}
