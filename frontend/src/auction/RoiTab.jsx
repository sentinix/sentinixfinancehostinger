import React from 'react';
import { inr, roiRows } from './calc.js';

export default function RoiTab({ group: g, clientName }) {
  const rows = roiRows(g);
  return (
    <div className="panel">
      <h2>Client ROI, {g.name}</h2>
      {rows.length === 0 ? (
        <p className="note">No members in this group yet.</p>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr><th className="l">Client</th><th>Months paid</th><th>Total paid</th><th>Took chit in month</th><th>Chit amount received</th><th>Gain / loss</th><th>ROI</th></tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const cls = r.wonMonth ? (r.gain < 0 ? 'neg' : 'pos') : '';
                return (
                  <tr key={r.cid}>
                    <td className="l">{clientName(r.cid)}</td>
                    <td>{r.months}</td>
                    <td>{inr(r.paid)}</td>
                    <td>{r.wonMonth || 'Not yet'}</td>
                    <td>{r.wonMonth ? inr(r.received) : '·'}</td>
                    <td className={cls}>{r.wonMonth ? inr(r.gain) : '·'}</td>
                    <td className={cls}>{r.wonMonth ? r.roi.toFixed(1) + '%' : '·'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="note">
        ROI = (chit amount received − total paid so far) ÷ total paid. It counts only the months entered in the
        auction sheet, so the figure becomes final once every month is filled.
      </p>
    </div>
  );
}
