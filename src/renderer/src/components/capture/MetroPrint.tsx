import React from 'react';
import { metroPage, type MetroView, type MetroWidget } from '../../../../shared/widgets/metro';
import {
  firstLastTexts, gapText, headwayText, lineText, metroNotes, metroSites, stationText, trainClock, trainNote, waysByLine, wayText, type MetroLabels,
} from '../../../../shared/widgets/metroLabels';
import { dayText, rangeText } from '../../../../shared/widgets/timetableLabels';
import './stockPrint.css';
import './metroPrint.css';

export function MetroPrint({ item: { widget, view }, labels }: { item: { widget: MetroWidget; view: MetroView }; labels: MetroLabels }): React.ReactElement {
  const page = metroPage(widget, view, Date.now());
  const sites = metroSites(widget, labels).map(({ name }) => name).join(labels.and);
  return (
    <div className="stock-card">
      <div className="stock-card-head">
        <span className="stock-card-name">{stationText(widget, labels)}</span>
        <span>{`${labels.title} ${dayText(widget.d, labels)}`}</span>
      </div>
      {waysByLine(widget).map((ways) => (
        <table key={`${ways[0].way.i} ${ways[0].way.l}`} className="metro-print">
          <caption>{lineText(ways[0].way, widget, labels)}</caption>
          <tbody>
            {ways.map(({ way, index }) => (
              <tr key={index}>
                <th scope="row">{wayText(way, labels)}</th>
                <td>{[...firstLastTexts(way, labels), ...(way.h ? [headwayText(way.h, labels)] : []), gapText(way, labels)].filter(Boolean).map((one) => <span key={one}>{one}</span>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      {page && (
        <div className="stock-card-picked">
          <div className="stock-card-row">
            <b>{wayText(page.way, labels)}</b>
            <span className="stock-card-muted">{rangeText(page.from, page.trains.length, page.total, labels)}</span>
          </div>
          <div className="metro-print-trains">
            {page.trains.map((train, n) => <span key={n}><b>{trainClock(train.at, labels)}</b>{` ${trainNote(train, labels)}`.trimEnd()}</span>)}
          </div>
        </div>
      )}
      {[...metroNotes(widget, labels), sites].map((note) => <div key={note} className="stock-card-row stock-card-muted">{note}</div>)}
    </div>
  );
}
