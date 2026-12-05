import type { SkillType } from './types';

export const FAIL_SOFT_SKILLS: ReadonlySet<SkillType> = new Set<SkillType>([
  'llm', 'browser', 'browser_js', 'bot', 'line_send', 'research', 'share', 'x_thread', 'x_media', 'youtube_download', 'mcp', 'calendar', 'mail_fetch', 'translate',
]);
