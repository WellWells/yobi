import { buildStockChartLabels, type StockChartLabels } from './stockChartLabels';
import { buildWeatherChartLabels, type WeatherChartLabels } from './weatherChartLabels';
import { buildAlmanacLabels, type AlmanacLabels } from './widgets/almanacLabels';
import { buildInvoiceLabels, type InvoiceLabels } from './widgets/invoiceLabels';
import { buildLawLabels, type LawLabels } from './widgets/lawLabels';
import { buildMetroLabels, type MetroLabels } from './widgets/metroLabels';
import { buildPlaceLabels, type PlaceLabels } from './widgets/placeLabels';
import { buildRateLabels, type RateLabels } from './widgets/rateLabels';
import { buildTimetableLabels, type TimetableLabels } from './widgets/timetableLabels';

export const ALERT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const;
export type AlertKind = typeof ALERT_KINDS[number];

export interface MarkdownLabels {
  footnotes: string;
  footnoteBack: string;
  alerts: Record<AlertKind, string>;
  stockChart: StockChartLabels;
  weatherChart: WeatherChartLabels;
  timetable: TimetableLabels;
  metro: MetroLabels;
  almanac: AlmanacLabels;
  invoice: InvoiceLabels;
  rate: RateLabels;
  law: LawLabels;
  place: PlaceLabels;
}

export function buildMarkdownLabels(t: (key: string) => string): MarkdownLabels {
  const timetable = buildTimetableLabels(t);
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
    stockChart: buildStockChartLabels(t),
    weatherChart: buildWeatherChartLabels(t),
    timetable,
    metro: buildMetroLabels(t, timetable),
    almanac: buildAlmanacLabels(t),
    invoice: buildInvoiceLabels(t),
    rate: buildRateLabels(t),
    law: buildLawLabels(t),
    place: buildPlaceLabels(t),
  };
}
