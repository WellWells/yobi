import { readWidget, readWidgetQuery, type TurnWidget, type WidgetQuery, type WidgetReply } from '../../shared/widgets/turnWidgets';
import { errorText } from '../../shared/errorText';
import { sendLog } from '../helpers';
import { getLangCache, t } from '../i18n';
import { NotPublishedError } from '../rail/railData';
import { loadAlmanac } from './loadAlmanac';
import { loadInvoice } from './loadInvoice';
import { loadLaw } from './loadLaw';
import { loadMetro } from './loadMetro';
import { loadPlace } from './loadPlace';
import { loadRate } from './loadRate';
import { loadTimetable } from './loadTimetable';

function load(query: WidgetQuery): Promise<TurnWidget | null> {
  switch (query.k) {
    case 'timetable': return loadTimetable(query);
    case 'metro': return loadMetro(query);
    case 'almanac': return loadAlmanac(query);
    case 'invoice': return loadInvoice();
    case 'rate': return loadRate(query);
    case 'law': return loadLaw(query);
    case 'place': return loadPlace(query);
  }
}

const reading = new Map<string, Promise<WidgetReply>>();

async function read(query: WidgetQuery): Promise<WidgetReply> {
  try {
    const found = await load(query);
    if (found === null) return { ok: false, none: true };
    const widget = readWidget(found);
    if (widget) return { ok: true, widget };
    sendLog(`⚠️ [Widget] ${query.k}: what was read is not whole`);
  } catch (error) {
    if (error instanceof NotPublishedError) return { ok: false, none: true, far: true };
    sendLog(`⚠️ [Widget] ${query.k}: ${errorText(error)}`);
  }
  return { ok: false, error: t(getLangCache(), `widget.error.${query.k}`) };
}

export function loadWidget(raw: unknown): Promise<WidgetReply> {
  const query = readWidgetQuery(raw);
  if (!query) return Promise.resolve({ ok: false, error: t(getLangCache(), 'widget.error.query') });
  const key = JSON.stringify(query);
  const shared = reading.get(key);
  if (shared) return shared;
  const started = read(query).finally(() => reading.delete(key));
  reading.set(key, started);
  return started;
}
