import React, { createContext, useContext, useEffect, useState } from 'react';
import type { CaptureTurn } from '../../../../shared/types';
import { MAP_CREDITS, PLACE_PHOTOS_PRINTED, standsForAnswer, type PlaceView, type PlaceWidget } from '../../../../shared/widgets/place';
import { dateText, dayHours, dayNote, numberText, sampleText, sourceText, weekdayName, type PlaceLabels } from '../../../../shared/widgets/placeLabels';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { mediaSrc } from '../../utils/mediaSrc';
import { dropOldMapPictures, heldMapPicture, mapPicture, openingCamera, type MapPicture } from '../widgets/place/mapRuntime';
import './stockPrint.css';
import './placePrint.css';

export const CapturePicturesContext = createContext<Readonly<Record<string, string>> | undefined>(undefined);

export const saidAbove = ({ charts = [], response }: Pick<CaptureTurn, 'charts' | 'response'>): boolean => (
  standsForAnswer(charts.flatMap((item) => ('widget' in item ? [item.widget] : [])), response)
);

const CREDIT = `© ${MAP_CREDITS.map(([name]) => name).join(' · ')}`;

export const mapOf = ({ at, extent }: PlaceWidget, view: PlaceView, tone: 'light' | 'dark', labels: PlaceLabels): MapPicture | null => (
  at ? { at, camera: view.c ?? openingCamera({ at, extent }), tone, locale: labels.locale } : null
);

function StillMap({ picture }: { picture: MapPicture }): React.ReactElement | null {
  const key = JSON.stringify(picture);
  const [src, setSrc] = useState<string | undefined>(() => heldMapPicture(picture));
  useEffect(() => {
    let gone = false;
    void mapPicture(JSON.parse(key) as MapPicture).then((url) => {
      if (!gone) setSrc(url ?? undefined);
      dropOldMapPictures();
    });
    return () => { gone = true; };
  }, [key]);
  return src ? <figure className="place-print-map"><img src={src} alt="" /><figcaption>{CREDIT}</figcaption></figure> : null;
}

function readable(url: string): string {
  try {
    return decodeURI(url).replace(/\s/g, encodeURIComponent);
  } catch {
    return url;
  }
}

const stars = (n: number): string => '★'.repeat(n) + '☆'.repeat(5 - n);

export function PlacePrint({ item: { widget, view }, labels, tone }: { item: { widget: PlaceWidget; view: PlaceView }; labels: PlaceLabels; tone: 'light' | 'dark' }): React.ReactElement {
  const held = useContext(CapturePicturesContext);
  const photos = widget.photos.flatMap((file) => (held ? held[file] ?? [] : mediaSrc(file))).slice(0, PLACE_PHOTOS_PRINTED);
  const picture = mapOf(widget, view, tone, labels);
  const reviews = widget.reviews.slice(0, view.n);
  const { rating, count, days, stars: spread } = widget;
  const most = Math.max(1, ...(spread ?? []));
  return (
    <div className="stock-card place-print">
      <div className="stock-card-head"><span className="stock-card-name">{widget.name}</span></div>
      <div className="stock-card-row">
        {rating !== undefined && <span><b>{rating.toFixed(1)}</b> <span className="place-print-stars">{stars(Math.round(rating))}</span></span>}
        {count !== undefined && <span>{fillTemplate(labels.ratings, { count: numberText(count, labels) })}</span>}
        {widget.kinds.slice(0, 1).map((kind) => <span key={kind}>{kind}</span>)}
        {widget.gone && <b>{labels.gone}</b>}
      </div>
      {photos.length > 0 && <div className="place-print-photos" data-tiles={photos.length}>{photos.map((src, i) => <div key={i}><img src={src} alt="" /></div>)}</div>}
      <div className="place-print-body">
        <div>
          {widget.address && <p>{widget.address}</p>}
          {widget.phone && <p>{widget.phone}</p>}
          {widget.website && <p className="place-print-link">{`${labels.website} `}<a href={widget.website}>{readable(widget.website)}</a></p>}
          <p className="place-print-link">{`${labels.maps[widget.map]} `}<a href={widget.link}>{readable(widget.link)}</a></p>
          {days.length > 0 && !widget.gone && (
            <table>
              <caption>{labels.hours}</caption>
              <tbody>{days.map((day) => <tr key={day.w}><th scope="row">{weekdayName(day.w, labels)}</th><td>{dayHours(day, labels)}{dayNote(day, labels) && <small>{` ${dayNote(day, labels)}`}</small>}</td></tr>)}</tbody>
            </table>
          )}
        </div>
        {picture && <StillMap picture={picture} />}
      </div>
      {widget.about && <p className="place-print-about">{widget.about}</p>}
      {view.more === 1 && widget.offers.map(([group, has]) => <p key={group} className="place-print-about"><span className="stock-card-muted">{group}</span> {has.join(labels.and)}</p>)}
      {(spread || reviews.length > 0) && (
        <div className="place-print-reviews">
          <div className="stock-card-head">
            <b>{labels.reviews}</b>
            {reviews.length > 0 && <span className="stock-card-row stock-card-muted">{sampleText(widget.q?.s ?? 'relevant', reviews.length, labels)}</span>}
          </div>
          <div className="place-print-spread">
            {spread && (
              <div>
                {[5, 4, 3, 2, 1].map((star) => (
                  <div key={star} className="place-print-bar">
                    <span>{`${star} ★`}</span><span className="place-print-track"><span style={{ width: `${(spread[star - 1] / most) * 100}%` }} /></span><span>{numberText(spread[star - 1], labels)}</span>
                  </div>
                ))}
              </div>
            )}
            {widget.topics.length > 0 && <div className="stock-card-row"><span className="stock-card-muted">{labels.topics}</span>{widget.topics.map(([topic, mentions]) => <span key={topic}>{`${topic} ${numberText(mentions, labels)}`}</span>)}</div>}
          </div>
          {reviews.map(({ a, s, d, x, y }, i) => (
            <div key={i} className="place-print-review">
              <div className="stock-card-row"><b>{a}</b>{s > 0 && <span className="place-print-stars">{stars(s)}</span>}{d && <span className="stock-card-muted">{dateText(d)}</span>}</div>
              <p>{x}</p>
              {y && <p className="place-print-reply"><b>{labels.reply}</b> {y}</p>}
            </div>
          ))}
        </div>
      )}
      <div className="stock-card-row stock-card-muted">{sourceText(widget, labels)}</div>
    </div>
  );
}
