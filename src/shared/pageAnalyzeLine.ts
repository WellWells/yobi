import { xAnalyzeInput } from './linkSites/registry';

export const PAGE_ANALYZE_FLOW_ID = 'builtin-page-analyze';

export function pageAnalyzeLink(line: string): string | null {
  const text = line.trim();
  const [link] = text.split(/\s+/);
  return link && /^https?:\/\//i.test(link) && xAnalyzeInput(link) === text ? link : null;
}
