import React from 'react';
import { invoicePeriodOf, type InvoiceView, type InvoiceWidget } from '../../../../shared/widgets/invoice';
import { claimText, invoiceNotes, periodName, prizeRows, tailRuleParts, type InvoiceLabels } from '../../../../shared/widgets/invoiceLabels';
import './stockPrint.css';
import './invoicePrint.css';

export function InvoicePrint({ item: { widget, view }, labels }: { item: { widget: InvoiceWidget; view: InvoiceView }; labels: InvoiceLabels }): React.ReactElement {
  const period = invoicePeriodOf(widget, view);
  return (
    <div className="stock-card">
      <div className="stock-card-head">
        <span className="stock-card-name">{labels.title}</span>
        <span>{periodName(period.p, labels)}</span>
      </div>
      <div className="stock-card-row stock-card-muted">{claimText(period, labels)}</div>
      <table className="invoice-print">
        <tbody>
          {prizeRows(period, labels).map((row) => {
            const [before, digits, after] = tailRuleParts(row.tail, labels);
            return (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                <td>
                  {row.numbers.length > 0
                    ? row.numbers.map((number) => (
                      <span key={number} className="invoice-print-number">
                        {row.id === 'first' ? <>{number.slice(0, -3)}<b>{number.slice(-3)}</b></> : number}
                      </span>
                    ))
                    : <>{before}{row.id === 'sixth' ? <b>{digits}</b> : digits}{after}</>}
                </td>
                <td>{row.amount}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {[...invoiceNotes(period, labels), labels.source].map((note) => <div key={note} className="stock-card-row stock-card-muted">{note}</div>)}
    </div>
  );
}
