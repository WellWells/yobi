import React from 'react';
import { widgetsOf, type TurnWidget } from '../../../../shared/widgets/turnWidgets';
import { widgetSlot } from '../../store/widgetStore';
import { AlmanacWidget } from './AlmanacWidget';
import { InvoiceWidget } from './InvoiceWidget';
import { LawWidget } from './LawWidget';
import { MetroWidget } from './MetroWidget';
import { PlaceWidget } from './place/PlaceWidget';
import { RateWidget } from './RateWidget';
import { TimetableWidget } from './TimetableWidget';

function drawn(widget: TurnWidget, slot: string, t: (key: string) => string, onAnalyzePlace?: () => void, onAsk?: (said: string) => void): React.ReactElement {
  switch (widget.k) {
    case 'timetable': return <TimetableWidget key={slot} opened={widget} slot={slot} t={t} onAsk={onAsk} />;
    case 'metro': return <MetroWidget key={slot} opened={widget} slot={slot} t={t} />;
    case 'almanac': return <AlmanacWidget key={slot} opened={widget} slot={slot} t={t} onAsk={onAsk} />;
    case 'invoice': return <InvoiceWidget key={slot} opened={widget} slot={slot} t={t} />;
    case 'rate': return <RateWidget key={slot} opened={widget} slot={slot} t={t} />;
    case 'law': return <LawWidget key={slot} opened={widget} slot={slot} t={t} />;
    case 'place': return <PlaceWidget key={slot} opened={widget} slot={slot} t={t} onAnalyze={onAnalyzePlace} />;
  }
}

export const TurnWidgets = React.memo<{
  meta: { wg?: unknown; t?: string };
  t: (key: string) => string;
  onAnalyzePlace?: () => void;
  onAsk?: (said: string) => void;
}>(({ meta, t, onAnalyzePlace, onAsk }) => (
  <>{widgetsOf(meta).map((widget) => drawn(widget, widgetSlot(meta.t, widget), t, onAnalyzePlace, onAsk))}</>
));
TurnWidgets.displayName = 'TurnWidgets';
