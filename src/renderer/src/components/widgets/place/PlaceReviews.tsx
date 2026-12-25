import React, { useEffect, useId, useRef, useState } from 'react';
import { Anchor, Box, Text, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { Sparkles } from 'lucide-react';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import {
  morePlaceReviews, PLACE_REVIEWS_FIRST, PLACE_REVIEWS_STEP, PLACE_SORTS, withReviews,
  type PlaceQuery, type PlaceReview, type PlaceSort, type PlaceView, type PlaceWidget,
} from '../../../../../shared/widgets/place';
import { dateText, numberText, sampleText, type PlaceLabels } from '../../../../../shared/widgets/placeLabels';
import type { ShownOf } from '../../../../../shared/widgets/turnWidgets';
import { announce } from '../../../store/announcerStore';
import type { WidgetAsked } from '../../../store/widgetStore';
import { AppButton } from '../../AppButton';
import { AppSegmentedControl } from '../../AppSegmentedControl';
import { WidgetRead } from '../WidgetRead';
import styles from './place.module.css';

type Translate = (key: string) => string;

export function Stars({ rating, labels }: { rating: number; labels: PlaceLabels }): React.ReactElement {
  return (
    <span className={styles.stars} role="img" aria-label={fillTemplate(labels.stars, { rating })}>
      <span aria-hidden>★★★★★</span>
      <span aria-hidden className={styles.starsOn} style={{ width: `${(rating / 5) * 100}%` }}>★★★★★</span>
    </span>
  );
}

function Clamped({ text, lines, t }: { text: string; lines: number; t: Translate }): React.ReactElement {
  const words = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const element = words.current;
    if (!element || open) return undefined;
    const measure = (): void => setCut(element.scrollHeight > element.clientHeight + 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, text]);
  return (
    <>
      <p ref={words} className={styles.words} data-open={open || undefined} style={{ '--lines': lines } as React.CSSProperties}>{text}</p>
      {(cut || open) && <UnstyledButton className={styles.unfold} aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? 'widget.place.fold' : 'widget.place.unfold')}</UnstyledButton>}
    </>
  );
}

function Review({ review: { a, s, d, x, y }, labels, t }: { review: PlaceReview; labels: PlaceLabels; t: Translate }): React.ReactElement {
  return (
    <li className={styles.review}>
      <Box className={styles.reviewHead}>
        <Text component="span" fz="inherit" fw={600} c="var(--text-primary)">{a}</Text>
        {s > 0 && <Stars rating={s} labels={labels} />}
        {d && <Text component="span" fz="inherit" c="var(--text-muted)">{dateText(d)}</Text>}
      </Box>
      <Clamped text={x} lines={4} t={t} />
      {y && (
        <Box className={styles.reply}>
          <Text component="span" fz="inherit" fw={600} c="var(--text-secondary)">{labels.reply}</Text>
          <Clamped text={y} lines={2} t={t} />
        </Box>
      )}
    </li>
  );
}

function Spread({ widget, labels }: { widget: PlaceWidget; labels: PlaceLabels }): React.ReactElement {
  const { stars, rating, count } = widget;
  const most = Math.max(1, ...(stars ?? []));
  return (
    <Box className={styles.spread}>
      {rating !== undefined && (
        <Box className={styles.average}>
          <Text component="span" className={styles.averageNumber}>{rating.toFixed(1)}</Text>
          <Stars rating={rating} labels={labels} />
          {count !== undefined && <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{fillTemplate(labels.ratings, { count: numberText(count, labels) })}</Text>}
        </Box>
      )}
      {stars && (
        <dl className={styles.bars}>
          {[5, 4, 3, 2, 1].map((star) => (
            <div key={star} className={styles.bar}>
              <dt><span aria-hidden>{`${star} ★`}</span><VisuallyHidden>{fillTemplate(labels.stars, { rating: star })}</VisuallyHidden></dt>
              <span className={styles.track} aria-hidden><span style={{ width: `${(stars[star - 1] / most) * 100}%` }} /></span>
              <dd>{numberText(stars[star - 1], labels)}</dd>
            </div>
          ))}
        </dl>
      )}
    </Box>
  );
}

interface PlaceReviewsProps {
  widget: PlaceWidget;
  view: PlaceView;
  look: (view: PlaceView) => void;
  add: (query: PlaceQuery, into: (read: PlaceWidget, now: ShownOf<PlaceWidget>) => ShownOf<PlaceWidget>) => Promise<ShownOf<PlaceWidget> | null>;
  asked?: WidgetAsked;
  onAnalyze?: () => void;
  openMap: (event: React.MouseEvent) => void;
  labels: PlaceLabels;
  t: Translate;
}

export function PlaceReviews({ widget, view, look, add, asked, onAnalyze, openMap, labels, t }: PlaceReviewsProps): React.ReactElement {
  const id = useId();
  const { q, reviews } = widget;
  const shown = reviews.slice(0, view.n);
  const reading = asked?.state === 'reading';
  const more = morePlaceReviews(widget);

  const read = async (query: PlaceQuery, n: (now: PlaceView) => number): Promise<void> => {
    const now = await add(query, (found, held) => ({ widget: withReviews(held.widget, found), view: { ...held.view, n: n(held.view) } }));
    if (now) announce(sampleText(query.s, Math.min(now.view.n, now.widget.reviews.length), labels));
  };
  const further = (): void => {
    if (reading) return;
    if (reviews.length > view.n) {
      const n = Math.min(reviews.length, view.n + PLACE_REVIEWS_STEP);
      look({ ...view, n });
      announce(sampleText(q?.s ?? 'relevant', n, labels));
    } else if (more) void read(more, (now) => now.n + PLACE_REVIEWS_STEP);
  };
  const retry = (): void => {
    if (asked?.query.k !== 'place') return;
    const longer = asked.query.s === q?.s && asked.query.c > q.c;
    void read(asked.query, (now) => (longer ? now.n + PLACE_REVIEWS_STEP : PLACE_REVIEWS_FIRST));
  };

  return (
    <Box component="section" className={styles.reviews} aria-labelledby={id}>
      <Box className={styles.reviewsHead}>
        <Text id={id} component="h3" m={0} fz="var(--font-size-md)" fw={700} c="var(--text-primary)">{labels.reviews}</Text>
        {onAnalyze && (
          <Box className={styles.analyze}>
            <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{t(widget.map === 'apple' ? 'widget.place.analyzeApple' : 'widget.place.analyzeNote')}</Text>
            <AppButton size="compact-sm" className={styles.small} leftSection={<Sparkles size={14} aria-hidden />} onClick={onAnalyze}>{t('placeCard.analyze')}</AppButton>
          </Box>
        )}
      </Box>
      {(widget.rating !== undefined || widget.stars) && <Spread widget={widget} labels={labels} />}
      {widget.topics.length > 0 && (
        <Box className={styles.topics}>
          <Text component="span" fz="inherit" c="var(--text-muted)">{labels.topics}</Text>
          {widget.topics.map(([topic, mentions]) => <span key={topic} className={styles.topic}>{topic}<small>{numberText(mentions, labels)}</small></span>)}
        </Box>
      )}
      {q && reviews.length > 0 && (
        <Box className={styles.order}>
          <Text id={`${id}-order`} component="span" fz="inherit" c="var(--text-muted)">{sampleText(q.s, shown.length, labels)}</Text>
          <AppSegmentedControl
            value={reading && asked.query.k === 'place' ? asked.query.s : q.s}
            options={PLACE_SORTS.map((sort) => ({ value: sort, label: labels.sorts[sort] }))}
            onChange={(sort) => { void read({ ...q, s: sort as PlaceSort, c: 20 }, () => PLACE_REVIEWS_FIRST); }}
            fullWidth={false}
            size="xs"
            quiet
            aria-labelledby={`${id}-order`}
          />
        </Box>
      )}
      {shown.length > 0 && <ul className={styles.list}>{shown.map((review, i) => <Review key={`${q?.s ?? ''} ${i}`} review={review} labels={labels} t={t} />)}</ul>}
      <WidgetRead asked={asked} none={t('widget.place.none')} onAgain={retry} t={t} />
      {q && (
        <Box mt={8}>
          {reviews.length === 0 && !asked && <AppButton variant="light" size="compact-sm" className={styles.small} onClick={() => { void read(q, () => PLACE_REVIEWS_FIRST); }}>{t('widget.place.read')}</AppButton>}
          {reviews.length > 0 && (reviews.length > view.n || more) && <AppButton variant="light" size="compact-sm" className={styles.small} aria-disabled={reading || undefined} onClick={further}>{t('widget.place.more')}</AppButton>}
          {reviews.length > 0 && reviews.length <= view.n && !more && <Anchor href={widget.link} fz="inherit" c="var(--accent-text)" onClick={openMap}>{fillTemplate(t('widget.place.rest'), { map: labels.maps[widget.map] })}</Anchor>}
        </Box>
      )}
    </Box>
  );
}
