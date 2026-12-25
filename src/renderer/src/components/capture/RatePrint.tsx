import React from 'react';
import { rateFields, type RateView, type RateWidget } from '../../../../shared/widgets/rate';
import { commonRows, currencyName, itemLine, otherDate, quotedText, rateLine, type RateLabels } from '../../../../shared/widgets/rateLabels';
import './stockPrint.css';
import './ratePrint.css';

export function RatePrint({ item: { widget, view }, labels }: { item: { widget: RateWidget; view: RateView }; labels: RateLabels }): React.ReactElement {
  const item = widget.w[view.i];
  const [left, right] = rateFields(widget, view);
  const others = widget.w.filter((one) => one !== item);
  return (
    <div className="stock-card">
      <div className="stock-card-head">
        <span className="stock-card-name">{labels.title}</span>
        <span>{quotedText(item, labels)}</span>
      </div>
      <div className="rate-print-body">
        <div>
          {left.text && right.text && (
            <div className="rate-print-amounts">
              {[left, right].map(({ code, text }, i) => (
                <span key={code}>{i > 0 && '＝ '}<b>{text}</b> {currencyName(code, labels)}</span>
              ))}
            </div>
          )}
          <div className="stock-card-row">{rateLine(widget, view, labels)}</div>
          {others.map((one) => (
            <div key={itemLine(one, labels)} className="stock-card-row">
              {itemLine(one, labels)} <span className="stock-card-muted">{otherDate(one, item, labels)}</span>
            </div>
          ))}
        </div>
        <table className="rate-print">
          <thead><tr><th scope="col">{currencyName(left.code, labels)}</th><th scope="col">{currencyName(right.code, labels)}</th></tr></thead>
          <tbody>{commonRows(widget, view).map((row) => <tr key={row.amount}><td>{row.from}</td><td>{row.to}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="stock-card-row stock-card-muted">{labels.note}</div>
    </div>
  );
}
