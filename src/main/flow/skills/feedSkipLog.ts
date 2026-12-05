import { SKIPPED_LOG_DAYS, SKIPPED_LOG_MAX, type SkippedArticle } from '../../../shared/feedSkip';
import { makeCheckpointStore } from '../checkpoint';

interface SkippedLog {
  items: SkippedArticle[];
}

const store = makeCheckpointStore<SkippedLog>('rss_skipped');

function recent(items: readonly SkippedArticle[], now: Date): SkippedArticle[] {
  const oldest = now.getTime() - SKIPPED_LOG_DAYS * 86_400_000;
  return items.filter((item) => Date.parse(item.at) >= oldest).slice(0, SKIPPED_LOG_MAX);
}

export async function readSkipped(stepId: string, now = new Date()): Promise<SkippedArticle[]> {
  const log = await store.load(stepId);
  return Array.isArray(log?.items) ? recent(log.items, now) : [];
}

export async function recordSkipped(stepId: string, skipped: readonly SkippedArticle[], now = new Date()): Promise<void> {
  if (skipped.length === 0) return;
  const links = new Set(skipped.map((item) => item.link));
  const kept = (await readSkipped(stepId, now)).filter((item) => !links.has(item.link));
  await store.save(stepId, { items: recent([...skipped, ...kept], now) });
}
