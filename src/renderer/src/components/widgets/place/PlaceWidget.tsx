import React, { useContext, useId } from 'react';
import { Anchor, Box, Text, UnstyledButton } from '@mantine/core';
import { ChevronDown, Clock, Globe, MapPin, Phone } from 'lucide-react';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { placeOpen, placeToday, type PlaceDay, type PlaceWidget as Place } from '../../../../../shared/widgets/place';
import { dayHours, dayNote, numberText, openText, sourceText, weekdayName, type PlaceLabels } from '../../../../../shared/widgets/placeLabels';
import { clipboardApi } from '../../../api/electronApi';
import { useHandheld } from '../../../hooks/useHandheld';
import { useNow } from '../../../hooks/useNow';
import { useTurnWidget, type WidgetProps } from '../../../hooks/useTurnWidget';
import { MarkdownLabelsContext } from '../../../utils/markdownConfig';
import { WidgetCard } from '../WidgetCard';
import { PlaceMap } from './PlaceMap';
import { PlacePhotos } from './PlacePhotos';
import { PlaceReviews, Stars } from './PlaceReviews';
import styles from './place.module.css';

const opens = (url: string) => (event: React.MouseEvent): void => { event.preventDefault(); void clipboardApi.openExternalUrl(url); };

function otherMap({ map, name, address, at }: Place): string | null {
  if (map === 'google') return at ? `https://maps.apple.com/?${new URLSearchParams({ q: name, ll: at.join(',') })}` : null;
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: `${name} ${address ?? ''}`.trim() })}`;
}

function Week({ days, today, labels }: { days: PlaceDay[]; today: PlaceDay | null; labels: PlaceLabels }): React.ReactElement {
  const from = today ? days.indexOf(today) : 0;
  return (
    <dl className={styles.week}>
      {[...days.slice(from), ...days.slice(0, from)].map((day) => (
        <div key={day.w} data-today={day === today || undefined}>
          <dt>{weekdayName(day.w, labels)}</dt>
          <dd>{dayHours(day, labels)}{dayNote(day, labels) && <small>{dayNote(day, labels)}</small>}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface PlaceWidgetProps extends WidgetProps<Place> { onAnalyze?: () => void }

export const PlaceWidget = React.memo<PlaceWidgetProps>(({ opened, slot, t, onAnalyze }) => {
  const labels = useContext(MarkdownLabelsContext)?.place;
  const { shown: { widget, view }, look, add, asked } = useTurnWidget(slot, opened);
  const now = useNow();
  const handheld = useHandheld();
  const id = useId();
  if (!labels) return null;

  const { at, days, about, offers } = widget;
  const state = placeOpen(widget, now);
  const open = state && openText(state, labels);
  const today = placeToday(widget, now);
  const note = today ? dayNote(today, labels) : '';
  const other = otherMap(widget);
  const detail = Boolean(about) || offers.length > 0;

  return (
    <WidgetCard kind="place" title={widget.name} foot={sourceText(widget, labels)} searched>
      <Box className={styles.sum}>
        {widget.rating !== undefined && (
          <span className={styles.rated}>
            <b>{widget.rating.toFixed(1)}</b>
            <Stars rating={widget.rating} labels={labels} />
            {widget.count !== undefined && fillTemplate(labels.ratings, { count: numberText(widget.count, labels) })}
          </span>
        )}
        {widget.kinds[0] && <span>{widget.kinds[0]}</span>}
        {widget.gone && <span className={styles.gone}>{labels.gone}</span>}
        {open && <span><b className={styles.state} data-open={state.open}>{open.state}</b>{open.next && ` · ${open.next}`}</span>}
      </Box>
      <PlacePhotos files={widget.photos} name={widget.name} t={t} />
      <Box className={styles.body} data-map={at ? '' : undefined}>
        <Box className={styles.facts}>
          {days.length > 0 && !widget.gone && (
            <Box className={styles.fact}>
              <Clock size={16} aria-hidden />
              <Box>
                <UnstyledButton className={styles.hours} aria-expanded={view.week === 1} aria-controls={`${id}-week`} onClick={() => look({ ...view, week: view.week ? undefined : 1 })}>
                  <span>{today ? fillTemplate(labels.todayHours, { hours: dayHours(today, labels) }) : labels.hours}{note && <small>{note}</small>}</span>
                  <ChevronDown size={16} aria-label={today ? labels.hours : undefined} aria-hidden={today ? undefined : true} />
                </UnstyledButton>
                <Box id={`${id}-week`}>{view.week === 1 && <Week days={days} today={today} labels={labels} />}</Box>
              </Box>
            </Box>
          )}
          {widget.address && <Box className={styles.fact}><MapPin size={16} aria-hidden /><span>{widget.address}</span></Box>}
          {widget.phone && (
            <Box className={styles.fact}>
              <Phone size={16} aria-hidden />
              {handheld ? <Anchor className={styles.tall} href={`tel:${widget.phone.replace(/[^\d+#*,]/g, '')}`} fz="inherit" c="var(--accent-text)">{widget.phone}</Anchor> : <span>{widget.phone}</span>}
            </Box>
          )}
          <Box className={styles.fact}>
            <Globe size={16} aria-hidden />
            <Box className={styles.ways}>
              {widget.website && <Anchor className={styles.tall} href={widget.website} fz="inherit" c="var(--accent-text)" onClick={opens(widget.website)}>{labels.website}</Anchor>}
              <Anchor className={styles.tall} href={widget.link} fz="inherit" c="var(--accent-text)" onClick={opens(widget.link)}>{labels.maps[widget.map]}</Anchor>
              {other && <Anchor className={styles.tall} href={other} fz="inherit" c="var(--accent-text)" onClick={opens(other)}>{labels.maps[widget.map === 'google' ? 'apple' : 'google']}</Anchor>}
            </Box>
          </Box>
          {detail && (
            <Box className={styles.detail}>
              {about && <Text fz="inherit" c="inherit" lh={1.6}>{about}</Text>}
              {offers.length > 0 && (
                <UnstyledButton className={styles.hours} aria-expanded={view.more === 1} aria-controls={`${id}-more`} onClick={() => look({ ...view, more: view.more ? undefined : 1 })}>
                  <span>{t('widget.place.offers')}</span>
                  <ChevronDown size={16} aria-hidden />
                </UnstyledButton>
              )}
              <Box id={`${id}-more`}>
                {view.more === 1 && <dl className={styles.offers}>{offers.map(([group, has]) => <div key={group}><dt>{group}</dt><dd>{has.join(labels.and)}</dd></div>)}</dl>}
              </Box>
            </Box>
          )}
        </Box>
        {at && <PlaceMap widget={{ ...widget, at }} camera={view.c} onMove={(c) => look({ ...view, c })} locale={labels.locale} t={t} />}
      </Box>
      {(widget.q || widget.reviews.length > 0 || onAnalyze) && (
        <PlaceReviews widget={widget} view={view} look={look} add={add} asked={asked} onAnalyze={onAnalyze} openMap={opens(widget.link)} labels={labels} t={t} />
      )}
    </WidgetCard>
  );
});
PlaceWidget.displayName = 'PlaceWidget';
