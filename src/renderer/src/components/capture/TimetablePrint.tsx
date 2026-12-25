import React from 'react';
import { operatorsIn, TIMETABLE_PAGE, timetableRows, type TimetableView, type TimetableWidget } from '../../../../shared/widgets/timetable';
import {
  amountText, classText, dayText, fareOf, gapTexts, legsOf, noteTexts, otherStations, rangeText, rideText, rideTimes, routeText, timetableSites, titleText, trainText, viaText,
  type TimetableLabels,
} from '../../../../shared/widgets/timetableLabels';
import './stockPrint.css';
import './timetablePrint.css';

export function TimetablePrint({ item: { widget, view }, labels }: { item: { widget: TimetableWidget; view: TimetableView }; labels: TimetableLabels }): React.ReactElement {
  const rows = timetableRows(widget, view);
  const page = rows.slice(view.from, view.from + TIMETABLE_PAGE);
  const operators = view.only ? [view.only] : operatorsIn(widget);
  const sites = timetableSites(widget, labels).map(({ name }) => name).join(labels.and);
  return (
    <div className="stock-card">
      <div className="stock-card-head">
        <span className="stock-card-name">{routeText(widget)}</span>
        <span>{dayText(widget.q.d, labels)}</span>
      </div>
      <div className="stock-card-row stock-card-muted">
        <span>{titleText(operators, labels)}</span>
        <span>{rangeText(view.from, page.length, rows.length, labels)}</span>
      </div>
      {view.via !== undefined && <div className="stock-card-row stock-card-muted">{viaText(widget, view.via, labels)}</div>}
      <table className="timetable-print">
        <tbody>
          {page.map((row, index) => {
            const { from, to, after } = rideTimes(row);
            const fare = fareOf(row, widget);
            const train = legsOf(row).map((leg) => [trainText(leg, labels), classText(leg)].filter(Boolean).join(' ')).join('＋');
            return (
              <tr key={index}>
                <th scope="row">
                  {after === 'both' && <small>{`${labels.nextDay} `}</small>}
                  {to === null ? from : `${from} → ${to}`}
                  {after === 'arrival' && <small>{` ${labels.nextDay}`}</small>}
                </th>
                <td>{rideText(row, labels)}</td>
                <td>{[train, otherStations(row, widget)].filter(Boolean).join('　')}</td>
                <td>{fare ? amountText(fare.a, labels) : fare === null && '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {[...gapTexts(widget, labels), ...noteTexts(widget, page, labels), sites].map((note) => <div key={note} className="stock-card-row stock-card-muted">{note}</div>)}
    </div>
  );
}
