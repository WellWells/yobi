import React from 'react';
import type { MarkdownLabels } from '../../../../shared/markdownLabels';
import type { ShownWidget } from '../../../../shared/widgets/turnWidgets';
import { AlmanacPrint } from './AlmanacPrint';
import { InvoicePrint } from './InvoicePrint';
import { LawPrint } from './LawPrint';
import { MetroPrint } from './MetroPrint';
import { PlacePrint } from './PlacePrint';
import { RatePrint } from './RatePrint';
import { TimetablePrint } from './TimetablePrint';

const ofKind = <K extends ShownWidget['widget']['k']>(item: ShownWidget, kind: K): item is Extract<ShownWidget, { widget: { k: K } }> => item.widget.k === kind;

export function WidgetPrint({ item, labels, tone }: { item: ShownWidget; labels: MarkdownLabels; tone: 'light' | 'dark' }): React.ReactElement | null {
  if (ofKind(item, 'timetable')) return <TimetablePrint item={item} labels={labels.timetable} />;
  if (ofKind(item, 'metro')) return <MetroPrint item={item} labels={labels.metro} />;
  if (ofKind(item, 'almanac')) return <AlmanacPrint item={item} labels={labels.almanac} />;
  if (ofKind(item, 'rate')) return <RatePrint item={item} labels={labels.rate} />;
  if (ofKind(item, 'law')) return <LawPrint item={item} labels={labels.law} />;
  if (ofKind(item, 'place')) return <PlacePrint item={item} labels={labels.place} tone={tone} />;
  return ofKind(item, 'invoice') ? <InvoicePrint item={item} labels={labels.invoice} /> : null;
}
