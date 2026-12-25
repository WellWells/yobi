import React from 'react';
import type { AlmanacView, AlmanacWidget } from '../../../../shared/widgets/almanac';
import { almanacNotes, dateText, dayTexts, foundText, gridWeeks, monthText, type AlmanacLabels } from '../../../../shared/widgets/almanacLabels';
import './stockPrint.css';
import './almanacPrint.css';

export function AlmanacPrint({ item: { widget, view }, labels }: { item: { widget: AlmanacWidget; view: AlmanacView }; labels: AlmanacLabels }): React.ReactElement {
  const day = dayTexts(widget.e[view.d], labels);
  const rows: [string, React.ReactNode][] = [
    [labels.yi, <>{day.yi.length === 0 && labels.none}{day.yi.map((word) => <span key={word} className="almanac-print-word">{word}</span>)}{day.wholeDay && <div>{day.wholeDay}</div>}</>],
    [labels.ji, day.ji.length > 0 ? day.ji.map((word) => <span key={word} className="almanac-print-word is-avoid">{word}</span>) : day.jiNone],
    [labels.clash, day.clash],
    [labels.evil, day.evil],
    [labels.hours, day.hours.map(({ name, clock }) => <span key={name} className="almanac-print-together">{name} {clock}</span>)],
  ];
  return (
    <div className="stock-card">
      <div className="stock-card-head">
        <span className="stock-card-name">{labels.title}</span>
        <span>{dateText(view.d, labels)}</span>
      </div>
      {widget.h && <div className="stock-card-row">{foundText(widget.h, labels)}</div>}
      <div className="almanac-print">
        <table className="almanac-print-month">
          <caption>{monthText(widget.q.m, labels)}</caption>
          <thead><tr>{labels.columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>
            {gridWeeks(widget).map((week) => (
              <tr key={week[0].date}>
                {week.map((one) => (
                  <td
                    key={one.date}
                    className={[one.inMonth ? '' : 'is-outside', one.rest ? 'is-rest' : '', one.ringed ? 'is-ringed' : '', one.date === view.d ? 'is-open' : ''].filter(Boolean).join(' ') || undefined}
                  >
                    <span className="almanac-print-number">{Number(one.date.slice(8))}</span>
                    <span className="almanac-print-lunar">{one.t}</span>
                    {one.o && <span className="almanac-print-mark">{one.o === 'off' ? labels.off : labels.work}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="almanac-print-day">
          <div className="almanac-print-lunar-date">{[day.lunar, day.festival].filter(Boolean).join(' · ')}</div>
          <div className="stock-card-muted">{[day.pillars, day.term, day.type].map((fact) => <span key={fact} className="almanac-print-together">{fact}</span>)}</div>
          <table className="almanac-print-rows">
            <tbody>{rows.map(([label, text]) => <tr key={label}><th scope="row">{label}</th><td>{text}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
      {almanacNotes(widget, labels).map((note) => <div key={note} className="stock-card-row stock-card-muted">{note}</div>)}
    </div>
  );
}
