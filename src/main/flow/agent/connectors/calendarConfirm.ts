import type { ActionForm, FormEdits, FormText } from '../../../../shared/actionForm';
import { clipLine, wholeCharsWithin } from '../../../../shared/textBudget';
import { eventArgs, optionalString } from '../../../calendar/calendarArgs';
import type { EventArgs } from '../../../calendar/calendarArgs';
import type { CalendarService, EventFacts } from '../../../calendar/calendarService';
import { changedArgs, createForm, deleteForm, editedValues, originalValues, timedHours, updateForm, valuesFor } from '../../../calendar/eventForm';
import type { EventValues, OriginalEvent } from '../../../calendar/eventForm';
import type { EventTimes } from '../../../calendar/eventIcs';
import { CalendarArgumentError } from '../../../calendar/eventTime';
import { FlowUserError } from '../../userError';
import type { Args, DescribedRow, EditedCall, StandsFor, ToolContract } from '../toolContracts';
import { escapeText } from './lineContractParts';

const ACTION_KEYS = {
  calendar_create_event: 'agent.mcp.confirm.action.createEvent',
  calendar_update_event: 'agent.mcp.confirm.action.updateEvent',
  calendar_delete_event: 'agent.mcp.confirm.action.deleteEvent',
} as const;

type CalendarWrite = keyof typeof ACTION_KEYS;

export function isCalendarWrite(tool: string): tool is CalendarWrite {
  return Object.hasOwn(ACTION_KEYS, tool);
}

async function service(): Promise<CalendarService> {
  return (await import('../../../calendar/calendarConnection')).calendarService;
}

function idOf(args: Args): string {
  return optionalString(args, 'event_id') ?? '';
}

async function originalOf(args: Args): Promise<OriginalEvent> {
  return (await service()).original(idOf(args));
}

async function checkWrite(tool: CalendarWrite, args: Args): Promise<string | null> {
  const asked = eventArgs(args);
  if (tool === 'calendar_create_event') {
    if (!asked.title?.trim()) return 'title is required';
    valuesFor(asked);
    await (await service()).choices(optionalString(args, 'calendar'));
    return null;
  }
  const original = await (await service()).readOriginal(idOf(args));
  if (tool === 'calendar_delete_event') return null;
  if (asked.title !== undefined && !asked.title.trim()) return 'title cannot be empty';
  return Object.keys(changedArgs(originalValues(original), valuesFor(asked, original))).length > 0
    ? null
    : 'Nothing to change: the event already is as asked. Give title, start, end, all_day, location or description a value it does not have';
}

function changeFor(args: Args, original: OriginalEvent): EventArgs {
  const asked = eventArgs(args);
  try {
    valuesFor(asked, original);
    return asked;
  } catch (err) {
    if (err instanceof CalendarArgumentError) return {};
    throw err;
  }
}

async function compose(tool: CalendarWrite, args: Args): Promise<ActionForm> {
  if (tool !== 'calendar_create_event') {
    const original = await originalOf(args);
    return tool === 'calendar_delete_event' ? deleteForm(original) : updateForm(changeFor(args, original), original);
  }
  const { calendars, chosen } = await (await service()).choices(optionalString(args, 'calendar'));
  return createForm(eventArgs(args), calendars, chosen.id);
}

function refusalText(err: unknown, refused: FormText): FormText {
  if (err instanceof FlowUserError) return { key: err.key, vars: err.vars };
  if (err instanceof CalendarArgumentError) return refused;
  throw err;
}

const hours = new WeakMap<Args, EventTimes>();

function hoursOf(args: Args, original?: OriginalEvent): EventTimes | undefined {
  return hours.get(args) ?? timedHours(original ? changeFor(args, original) : eventArgs(args), original);
}

function keepHours(args: Args, times: EventTimes, before: EventTimes | undefined): void {
  if (times.allDay && before) hours.set(args, before);
}

async function applyCreate(args: Args, edits: FormEdits, form: ActionForm): Promise<EditedCall> {
  const calendar = String(edits.calendar ?? '');
  try {
    await (await service()).choices(calendar);
  } catch (err) {
    return { errors: { calendar: refusalText(err, { key: 'agent.confirm.form.event.error.calendarClosed' }) } };
  }
  const timed = hoursOf(args);
  const edited = editedValues(edits, form, timed);
  if ('errors' in edited) return edited;
  const { title, start, end, all_day: allDay, location, description } = edited.values;
  const approved: Args = { calendar, title, start, end, ...(allDay ? { all_day: true } : {}), ...(location ? { location } : {}), ...(description ? { description } : {}) };
  keepHours(approved, edited.times, timed);
  return { args: approved };
}

async function applyExisting(tool: CalendarWrite, args: Args, edits: FormEdits, form: ActionForm): Promise<EditedCall> {
  let original: OriginalEvent;
  try {
    original = await (await service()).readOriginal(idOf(args));
  } catch (err) {
    return { errors: { '': refusalText(err, { key: 'agent.confirm.form.event.error.cannotChange' }) } };
  }
  if (form.version !== original.version) return { errors: { '': { key: 'agent.confirm.form.event.error.changed' } } };
  let approved: Args = { event_id: idOf(args) };
  if (tool === 'calendar_update_event') {
    const timed = hoursOf(args, original);
    const edited = editedValues(edits, form, timed, original);
    if ('errors' in edited) return edited;
    const changes = changedArgs(originalValues(original), edited.values);
    if (Object.keys(changes).length === 0) return { errors: { '': { key: 'agent.confirm.form.event.error.nothingChanged' } } };
    approved = { ...approved, ...changes };
    keepHours(approved, edited.times, timed);
  }
  const facts: EventFacts = { version: original.version };
  return { args: approved, facts };
}

async function standsFor(tool: CalendarWrite, args: Args): Promise<StandsFor> {
  const calendar = await service();
  if (tool === 'calendar_create_event') {
    const { id } = (await calendar.choices(optionalString(args, 'calendar'))).chosen;
    const facts: EventFacts = { calendar: id };
    return { id, facts };
  }
  const { version } = await calendar.readOriginal(idOf(args));
  const facts: EventFacts = { version };
  return { id: version, facts };
}

function whenText({ start, end }: EventValues): string {
  const from = start.replace('T', ' ');
  if (start === end) return from;
  return `${from} – ${end.includes('T') && end.slice(0, 10) === start.slice(0, 10) ? end.slice(11) : end.replace('T', ' ')}`;
}

type DetailKey = Extract<DescribedRow['key'], 'title' | 'when' | 'location' | 'notes'>;

function details(values: EventValues): Record<DetailKey, string> {
  return { title: values.title, when: whenText(values), location: values.location, notes: values.description };
}

const ROW_MAX = 1_500;
const BEFORE_MAX = 300;

function detailRow(key: DetailKey, value: string, before = ''): DescribedRow {
  const lead = before ? `${clipLine(before, BEFORE_MAX)} → ` : '';
  const shown = wholeCharsWithin(value, ROW_MAX);
  if (shown.length === value.length) return { key, value: `${lead}${value}` };
  const more = String([...value.slice(shown.length)].length);
  return { key, value: `${lead}${shown}… (${more} more characters)`, valueKey: 'agent.mcp.confirm.longText', vars: { text: escapeText(`${lead}${shown}`), more } };
}

function detailRows(values: EventValues, keys: readonly DetailKey[]): DescribedRow[] {
  const shown = details(values);
  return keys.filter((key) => shown[key]).map((key) => detailRow(key, shown[key]));
}

function changeRows(before: EventValues, after: EventValues): DescribedRow[] {
  const was = details(before);
  const becomes = details(after);
  return (Object.keys(was) as DetailKey[]).filter((key) => was[key] !== becomes[key]).map((key): DescribedRow => {
    if (becomes[key]) return detailRow(key, becomes[key], was[key]);
    const before = clipLine(was[key], BEFORE_MAX);
    return { key, value: `(cleared; it was: ${before})`, valueKey: 'agent.mcp.confirm.cleared', vars: { before: escapeText(before) } };
  });
}

async function effects(tool: CalendarWrite, args: Args): Promise<DescribedRow[]> {
  if (tool === 'calendar_create_event') {
    const { chosen } = await (await service()).choices(optionalString(args, 'calendar'));
    return [{ key: 'calendar', value: chosen.name }];
  }
  const original = await originalOf(args);
  const before = originalValues(original);
  const about: DescribedRow[] = [{ key: 'event', value: before.title || idOf(args) }, { key: 'calendar', value: original.calendar.name }];
  if (tool === 'calendar_delete_event') return [...about, ...detailRows(before, ['when', 'location', 'notes'])];
  return [...about, ...changeRows(before, valuesFor(eventArgs(args), original))];
}

export function calendarConfirm(tool: CalendarWrite): Required<Pick<ToolContract, 'precheck' | 'compose' | 'applyEdits' | 'describe' | 'effects' | 'standsFor'>> {
  return {
    precheck: async (args) => {
      try {
        return await checkWrite(tool, args);
      } catch (err) {
        if (err instanceof CalendarArgumentError || err instanceof FlowUserError) return err.message;
        throw err;
      }
    },
    compose: (args) => compose(tool, args),
    applyEdits: (args, edits, form) => (tool === 'calendar_create_event' ? applyCreate(args, edits, form) : applyExisting(tool, args, edits, form)),
    describe: (args) => [
      { key: 'action', value: tool, valueKey: ACTION_KEYS[tool] },
      ...(tool === 'calendar_create_event' ? detailRows(valuesFor(eventArgs(args)), ['title', 'when', 'location', 'notes']) : []),
    ],
    effects: (args) => effects(tool, args),
    standsFor: (args) => standsFor(tool, args),
  };
}
