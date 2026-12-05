export const ALERT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const;
export type AlertKind = typeof ALERT_KINDS[number];

export interface MarkdownLabels {
  footnotes: string;
  footnoteBack: string;
  alerts: Record<AlertKind, string>;
}

export function buildMarkdownLabels(t: (key: string) => string): MarkdownLabels {
  return {
    footnotes: t('markdown.footnotes'),
    footnoteBack: t('markdown.footnoteBack'),
    alerts: {
      note: t('markdown.alert.note'),
      tip: t('markdown.alert.tip'),
      important: t('markdown.alert.important'),
      warning: t('markdown.alert.warning'),
      caution: t('markdown.alert.caution'),
    },
  };
}
