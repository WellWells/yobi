import type { FlowStepRead, SkillInstance, SkillType } from '../../shared/types';
import { getLangCache, t } from '../i18n';

export function titleHintFor(type: SkillType, subVars: Record<string, string>): string {
  const place = (subVars.place ?? '').trim();
  if (type === 'gmap_reviews' && place) return t(getLangCache(), 'mapReviews.title', { place });
  if (type === 'youtube' || type === 'youtube_info' || type === 'youtube_download' || type === 'sticker_store') return (subVars.title ?? '').trim();
  if (type === 'x_media') {
    const title = (subVars.title ?? '').trim();
    if (title) return title;
    const who = (subVars.name ?? '').trim() || (subVars.author ?? '').trim();
    const said = (subVars.text ?? '').split('\n').map((line) => line.trim()).find(Boolean)?.slice(0, 40) ?? '';
    return [who, said].filter(Boolean).join(': ');
  }
  return '';
}

export const LLM_EXPORT_FIELDS = ['png', 'webp', 'pdf'] as const;

export function resultTextFor(type: SkillType, output: string, subVars: Record<string, string>): string {
  if (type === 'youtube_download' || type === 'sticker_store') return (subVars.summary ?? '').trim() || output;
  if (type === 'x_media') return [subVars.message, subVars.summary || subVars.notice].filter((part) => part?.trim()).join('\n\n') || output;
  if (type === 'llm') {
    const files = [...new Set(LLM_EXPORT_FIELDS.map((format) => subVars[format] ?? '').filter(Boolean))];
    if (files.length > 1) return files.join('\n');
  }
  return output;
}

export const NON_RESULT_STEP_TYPES = new Set<SkillType>(['loop', 'end_loop', 'if', 'end_if', 'comment', 'bot', 'line_send', 'break', 'continue', 'stop']);

interface StepOutput {
  output: string;
  subVars: Record<string, string>;
}

export function unwrapStepOutput(type: SkillType, raw: string): StepOutput {
  if (type === 'youtube') {
    try {
      const env = JSON.parse(raw) as {
        transcript?: unknown;
        title?: unknown;
        isFailed?: unknown;
        image?: unknown;
        note?: unknown;
        unread?: unknown;
      };
      if (env && typeof env.transcript === 'string') {
        const transcript = env.transcript;
        const title = typeof env.title === 'string' ? env.title : '';
        const isFailed = env.isFailed === '1' ? '1' : '0';
        const image = typeof env.image === 'string' ? env.image : '';
        const subVars: Record<string, string> = { title, transcript, isFailed, image };
        if (typeof env.note === 'string' && env.note) subVars.note = env.note;
        if (env.unread === '1') subVars.unread = '1';
        return { output: transcript, subVars };
      }
    } catch {
    }
    return { output: raw, subVars: {} };
  }
  if (type === 'browser') {
    try {
      const env = JSON.parse(raw) as { output?: unknown; image?: unknown };
      if (env && typeof env.output === 'string' && typeof env.image === 'string') {
        return { output: env.output, subVars: { image: env.image } };
      }
    } catch {
    }
    return { output: raw, subVars: {} };
  }
  if (type === 'stock' || type === 'forex' || type === 'weather' || type === 'air_quality' || type === 'calendar' || type === 'mail_fetch' || type === 'almanac' || type === 'tw_invoice' || type === 'app_store' || type === 'price_search' || type === 'gmap_reviews' || type === 'research' || type === 'sysinfo' || type === 'share' || type === 'line_read' || type === 'telegram_read' || type === 'mcp' || type === 'x_thread' || type === 'x_media' || type === 'youtube_info' || type === 'youtube_download' || type === 'sticker_store' || type === 'on_change') {
    try {
      const env = JSON.parse(raw) as Record<string, unknown>;
      if (env && typeof env.output === 'string') {
        const subVars: Record<string, string> = {};
        for (const [k, v] of Object.entries(env)) {
          if (k !== 'output' && typeof v === 'string') subVars[k] = v;
        }
        return { output: env.output, subVars };
      }
    } catch {
    }
    return { output: raw, subVars: {} };
  }
  if (type === 'browser_open') {
    try {
      const env = JSON.parse(raw) as { id?: unknown; title?: unknown; url?: unknown };
      if (env && typeof env.id === 'string') {
        return {
          output: env.id,
          subVars: {
            title: typeof env.title === 'string' ? env.title : '',
            url: typeof env.url === 'string' ? env.url : '',
          },
        };
      }
    } catch {
    }
    return { output: raw, subVars: {} };
  }
  return { output: raw, subVars: {} };
}

const LIST_STEPS = new Set<SkillType>([
  'rss', 'scraper', 'youtube_subs', 'x_posts', 'ptt_board', 'x_trends', 'search', 'file_list',
  'calendar', 'mail_fetch', 'gmap_reviews', 'almanac', 'stock',
]);
const COUNTED_STEPS = new Set<SkillType>(['line_read', 'telegram_read', 'research', 'price_search']);
const LOOKUP_STEPS = new Set<SkillType>(['stock', 'forex', 'weather', 'air_quality']);

function parsed(output: string): unknown {
  try {
    return JSON.parse(output);
  } catch {
    return undefined;
  }
}

function needsFullNumber(result: { matches?: { status?: unknown }[] } | null): boolean {
  const matches = result?.matches ?? [];
  return matches.some((match) => match.status === 'maybe') && !matches.some((match) => match.status === 'won');
}

export function stepReadOf(type: SkillType, output: string, subVars: Record<string, string>): FlowStepRead | undefined {
  if (LOOKUP_STEPS.has(type) && subVars.isFailed === '1') return { count: 0, failed: true };
  if (type === 'gmap_reviews' && subVars.place === undefined) return { count: 0, failed: true };
  if (LIST_STEPS.has(type)) {
    const rows = parsed(output);
    if (!Array.isArray(rows)) return undefined;
    const count = rows.filter((row) => !(row as { isFailed?: unknown } | null)?.isFailed).length;
    return count === 0 && rows.length > 0 ? { count, failed: true } : { count };
  }
  if (COUNTED_STEPS.has(type)) return subVars.count ? { count: Number(subVars.count) } : undefined;
  if (type === 'tw_invoice') {
    const results = (parsed(output) as { results?: unknown } | undefined)?.results;
    if (!Array.isArray(results)) return undefined;
    const toCheck = results.filter(needsFullNumber).length;
    return { count: results.length, won: Number(subVars.count), ...(toCheck ? { toCheck } : {}) };
  }
  return undefined;
}

export function clearStepOutputFields(step: SkillInstance, context: Map<string, string>): void {
  if (!step.outputKey) return;
  if (step.type === 'llm') {
    for (const field of ['text', 'file', 'png', 'webp', 'pdf', 'isPartial']) {
      context.set(`${step.outputKey}.${field}`, '');
    }
  }
  if (step.type !== 'browser') return;
  const prefix = `${step.outputKey}.`;
  for (const key of context.keys()) {
    if (!key.startsWith(prefix)) continue;
    const field = key.slice(prefix.length);
    if (/^page[1-9]\d*$/.test(field) || field === 'image') context.set(key, '');
  }
}
