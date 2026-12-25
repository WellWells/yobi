import type { FlowDefinition, SkillInstance, SkillType } from '../../../shared/types';
import { DEFAULT_SKILL_CONFIG, SKILLS_WITHOUT_OUTPUT_KEY } from '../../../shared/flowSkillSchema';
import { checkBlockStructure, findMatchingMarker, loopVarName } from '../../../shared/flowBlockStructure';
import { renameOutputReferences, renameReferences } from '../../../shared/flowOutputRename';
import { escapeRegExp } from '../../../shared/regex';

export { renameReferences };

export const DEFAULT_OUTPUT_BASE: Partial<Record<SkillType, string>> = {
  browser_open: 'tab',
  forex: 'currency',
  random: 'rand',
  on_change: 'changed',
};

export function createId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultStep(type: SkillType = 'shell', outputKey?: string, t: (key: string) => string = (k) => k): SkillInstance {
  const id = createId();
  const config = { ...DEFAULT_SKILL_CONFIG[type] };
  const labelMap: Record<SkillType, string> = {
    shell: t('flow.skill.shell'),
    run: t('flow.skill.run'),
    js: t('flow.skill.js'),
    browser: t('flow.skill.browser'),
    browser_open: t('flow.skill.browser_open'),
    browser_js: t('flow.skill.browser_js'),
    browser_close: t('flow.skill.browser_close'),
    llm: t('flow.skill.llm'),
    clipboard: t('flow.skill.clipboard'),
    delay: t('flow.skill.delay'),
    notify: t('flow.skill.notify'),
    capture: t('flow.skill.capture'),
    share: t('flow.skill.share'),
    bot: t('flow.skill.bot'),
    rss: t('flow.skill.rss'),
    stop: t('flow.skill.stop'),
    comment: t('flow.skill.comment'),
    scraper: t('flow.skill.scraper'),
    search: t('flow.skill.search'),
    research: t('flow.skill.research'),
    gmap_reviews: t('flow.skill.gmap_reviews'),
    line_read: t('flow.skill.line_read'),
    line_send: t('flow.skill.line_send'),
    telegram_read: t('flow.skill.telegram_read'),
    mcp: t('flow.skill.mcp'),
    loop: t('flow.skill.loop'),
    end_loop: t('flow.skill.end_loop'),
    if: t('flow.skill.if'),
    end_if: t('flow.skill.end_if'),
    on_change: t('flow.skill.on_change'),
    break: t('flow.skill.break'),
    continue: t('flow.skill.continue'),
    sysinfo: t('flow.skill.sysinfo'),
    http: t('flow.skill.http'),
    youtube: t('flow.skill.youtube'),
    youtube_subs: t('flow.skill.youtube_subs'),
    youtube_info: t('flow.skill.youtube_info'),
    youtube_download: t('flow.skill.youtube_download'),
    sticker_store: t('flow.skill.sticker_store'),
    x_posts: t('flow.skill.x_posts'),
    x_thread: t('flow.skill.x_thread'),
    x_trends: t('flow.skill.x_trends'),
    x_media: t('flow.skill.x_media'),
    ptt_board: t('flow.skill.ptt_board'),
    power: t('flow.skill.power'),
    restart_app: t('flow.skill.restart_app'),
    file_write: t('flow.skill.file_write'),
    file_read: t('flow.skill.file_read'),
    file_list: t('flow.skill.file_list'),
    file_delete: t('flow.skill.file_delete'),
    file_download: t('flow.skill.file_download'),
    email_send: t('flow.skill.email_send'),
    text: t('flow.skill.text'),
    translate: t('flow.skill.translate'),
    stock: t('flow.skill.stock'),
    forex: t('flow.skill.forex'),
    weather: t('flow.skill.weather'),
    air_quality: t('flow.skill.air_quality'),
    calendar: t('flow.skill.calendar'),
    mail_fetch: t('flow.skill.mail_fetch'),
    almanac: t('flow.skill.almanac'),
    tw_invoice: t('flow.skill.tw_invoice'),
    app_store: t('flow.skill.app_store'),
    price_search: t('flow.skill.price_search'),
    random: t('flow.skill.random'),
  };
  const noOutputKey = SKILLS_WITHOUT_OUTPUT_KEY.includes(type);
  return {
    id,
    type,
    label: labelMap[type],
    config,
    outputKey: outputKey ?? (noOutputKey ? '' : `${type}_1`),
  };
}

export function createDefaultFlow(t: (key: string) => string = (k) => k): FlowDefinition {
  return {
    id: createId(),
    name: t('flow.newFlow'),
    description: '',
    enabled: true,
    trigger: { type: 'manual' },
    steps: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function cloneFlow(flow: FlowDefinition): FlowDefinition {
  return JSON.parse(JSON.stringify(flow)) as FlowDefinition;
}

export { findMatchingMarker };

export function nextFreeOutputKey(base: string, steps: SkillInstance[], start: number): string {
  const taken = new Set(steps.map((s) => s.outputKey?.trim()).filter(Boolean));
  let n = Math.max(1, start);
  while (taken.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

export function copyStepBlock(steps: SkillInstance[], index: number): { insertAt: number; copies: SkillInstance[] } | null {
  const source = steps[index];
  if (!source || source.type === 'end_loop' || source.type === 'end_if') return null;
  const match = source.type === 'loop' || source.type === 'if' ? findMatchingMarker(steps, index) : -1;
  const end = match > index ? match : index;
  const block = steps.slice(index, end + 1);
  const taken = [...steps];
  const renames = new Map<string, string>();
  const copies = block.map((original) => {
    const copy = JSON.parse(JSON.stringify(original)) as SkillInstance;
    copy.id = createId();
    const key = original.outputKey?.trim();
    if (key && !SKILLS_WITHOUT_OUTPUT_KEY.includes(original.type)) {
      const numbered = /^(.*)_(\d+)$/.exec(key);
      const next = numbered
        ? nextFreeOutputKey(numbered[1], taken, Number(numbered[2]) + 1)
        : nextFreeOutputKey(key, taken, 2);
      copy.outputKey = next;
      renames.set(key, next);
      taken.push(copy);
    }
    return copy;
  });
  for (const copy of copies) {
    copy.config = Object.fromEntries(
      Object.entries(copy.config).map(([field, value]) => [field, typeof value === 'string' ? renameReferences(value, renames) : value]),
    );
  }
  return { insertAt: end + 1, copies };
}

export function stepRunKey(step: SkillInstance): string {
  const config = Object.fromEntries(Object.entries(step.config).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify([step.type, step.label, step.outputKey ?? '', config]);
}

export function stepInsertIndex(steps: SkillInstance[]): number {
  const last = steps[steps.length - 1];
  return last && (last.type === 'end_loop' || last.type === 'end_if') ? steps.length - 1 : steps.length;
}

const NON_LOOP_SOURCES: ReadonlySet<SkillType> = new Set<SkillType>(['clipboard', 'bot', 'loop', ...SKILLS_WITHOUT_OUTPUT_KEY]);

export function freeLoopVarName(steps: SkillInstance[], at: number): string {
  const open: string[] = [];
  for (let i = 0; i < Math.min(at, steps.length); i++) {
    const step = steps[i];
    if (step.type === 'loop') open.push(loopVarName(step));
    else if (step.type === 'end_loop') open.pop();
  }
  if (!open.includes('item')) return 'item';
  let n = 2;
  while (open.includes(`item${n}`)) n++;
  return `item${n}`;
}

export function findLoopSource(steps: SkillInstance[], before: number): SkillInstance | undefined {
  for (let i = Math.min(before, steps.length) - 1; i >= 0; i--) {
    const step = steps[i];
    if (step.type === 'end_loop') {
      const open = findMatchingMarker(steps, i);
      if (open >= 0) i = open;
      continue;
    }
    if (NON_LOOP_SOURCES.has(step.type) || !step.outputKey?.trim()) continue;
    return step;
  }
  return undefined;
}

const MAIN_OWNED_FIELDS: ReadonlySet<string> = new Set(['updatedAt']);

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function inOrder(picked: ReadonlyMap<string, SkillInstance>, first: SkillInstance[], second: SkillInstance[]): SkillInstance[] {
  const ids = first.filter(({ id }) => picked.has(id)).map(({ id }) => id);
  let after = -1;
  second.forEach(({ id }, index) => {
    if (!picked.has(id)) return;
    const at = ids.indexOf(id);
    if (at >= 0) {
      after = at;
      return;
    }
    const opener = findMatchingMarker(second, index);
    if (opener >= 0 && opener < index) after = Math.max(...second.slice(opener, index).map((inside) => ids.indexOf(inside.id)));
    after += 1;
    ids.splice(after, 0, id);
  });
  return ids.map((id) => picked.get(id)!);
}

function blocksAround(steps: SkillInstance[]): Map<string, string[]> {
  const open: string[] = [];
  return new Map(steps.map(({ id, type }) => {
    if (type === 'end_loop' || type === 'end_if') open.pop();
    const around = [...open];
    if (type === 'loop' || type === 'if') open.push(id);
    return [id, around];
  }));
}

function keepsBlocks(merged: SkillInstance[], here: SkillInstance[], base: SkillInstance[], saved: SkillInstance[]): boolean {
  const [mine, before, theirs] = [blocksAround(here), blocksAround(base), blocksAround(saved)];
  return [...blocksAround(merged)].every(([id, now]) => {
    const [a, b] = [mine.get(id) ?? theirs.get(id) ?? [], theirs.get(id) ?? mine.get(id) ?? []];
    const was = before.get(id) ?? [];
    return now.every((block) => a.includes(block) || b.includes(block))
      && [...a, ...b].every((block) => now.includes(block) || (was.includes(block) && !(a.includes(block) && b.includes(block))));
  });
}

const outputNames = (steps: SkillInstance[]): Map<string, string> => new Map(steps.map(({ id, outputKey }) => [id, outputKey?.trim() ?? '']));

function namedApart(merged: SkillInstance[], here: SkillInstance[], base: SkillInstance[], saved: SkillInstance[], edited: ReadonlySet<string>): SkillInstance[] | null {
  const [mine, before, theirs] = [outputNames(here), outputNames(base), outputNames(saved)];
  let steps = merged;
  for (const { id } of merged.filter((step) => edited.has(step.id))) {
    const name = mine.get(id);
    const clash = name && theirs.get(id) !== name && merged.some((other) => !edited.has(other.id) && theirs.get(other.id) === name && mine.get(other.id) !== name);
    if (!clash) continue;
    if ([...before.values()].includes(name)) return null;
    const [, stem, count] = /^(.*)_(\d+)$/.exec(name) ?? [undefined, name, '1'];
    const next = nextFreeOutputKey(stem, steps, Number(count) + 1);
    const read = renameOutputReferences(steps, name, next);
    steps = steps.map((step, at) => {
      if (!edited.has(step.id)) return step;
      return step.id === id ? { ...read[at], outputKey: next } : read[at];
    });
    const stillRead = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(name)}(?![\\p{L}\\p{N}_])`, 'u');
    if (steps.some((step) => edited.has(step.id) && Object.values(step.config).some((value) => typeof value === 'string' && stillRead.test(value)))) return null;
  }
  return steps;
}

function mergeSteps(here: SkillInstance[], base: SkillInstance[], saved: SkillInstance[]): SkillInstance[] {
  const byId = (steps: SkillInstance[]): Map<string, SkillInstance> => new Map(steps.map((step) => [step.id, step]));
  const [mine, before, theirs] = [byId(here), byId(base), byId(saved)];
  if (same(saved, base) || mine.size < here.length || theirs.size < saved.length) return here;

  const edited = new Set<string>();
  here.forEach((step, index) => {
    if (same(step, before.get(step.id))) return;
    edited.add(step.id);
    const marker = findMatchingMarker(here, index);
    if (marker >= 0) edited.add(here[marker].id);
  });
  const picked = byId([
    ...here.filter(({ id }) => edited.has(id) || theirs.has(id)).map((step) => (edited.has(step.id) ? step : theirs.get(step.id)!)),
    ...saved.filter(({ id }) => !mine.has(id) && !before.has(id)),
  ]);
  const moved = !same(here.filter(({ id }) => before.has(id)).map(({ id }) => id), base.filter(({ id }) => mine.has(id)).map(({ id }) => id));
  const orders = [inOrder(picked, here, saved), inOrder(picked, saved, here)];
  if (!moved && here.every(({ id }) => before.has(id))) orders.reverse();
  const merged = orders.find((steps) => !checkBlockStructure(steps) && keepsBlocks(steps, here, base, saved));
  return (merged && namedApart(merged, here, base, saved, edited)) ?? here;
}

export function mergeSaveReply(current: FlowDefinition, sent: FlowDefinition, saved: FlowDefinition): FlowDefinition {
  const cur = current as unknown as Record<string, unknown>;
  const req = sent as unknown as Record<string, unknown>;
  const reply = saved as unknown as Record<string, unknown>;
  const keys = [...Object.keys(reply), ...Object.keys(cur).filter((k) => !(k in reply))];
  const merged: Record<string, unknown> = {};
  for (const key of keys) {
    const edited = !MAIN_OWNED_FIELDS.has(key) && !same(cur[key], req[key]);
    const value = edited ? cur[key] : reply[key];
    if (value !== undefined) merged[key] = value;
    if (edited && key === 'steps') merged.steps = mergeSteps(current.steps, sent.steps, saved.steps);
  }
  return merged as unknown as FlowDefinition;
}
