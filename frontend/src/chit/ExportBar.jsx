import React, { useState } from 'react';
import { printTable, pdfTable, excelTable } from './exportTable.js';

// Print / PDF / Excel buttons for a table. make() builds the table when a button is pressed, so it is always what is on the screen. A screen with its own layout
// (Month sheet) passes its own print / pdf / excel, which are given what make() returns.
export default function ExportBar({ make, small = true, L = (en) => en, print = printTable, pdf = pdfTable, excel = excelTable }) {
  const [note, setNote] = useState('');
  const run = async f => { setNote(''); try { const r = await f(make()); if (r === 'print') setNote(L('Tamil text: choose “Save as PDF” in the print window.', 'தமிழ் எழுத்துக்களுக்கு: பிரிண்ட் விண்டோவில் “Save as PDF” தேர்ந்தெடுக்கவும்.')); } catch (e) { setNote(e.message); } };
  const cls = 'btn' + (small ? ' sm' : '');
  return (
    <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
      <button type="button" className={cls} onClick={() => run(print)}>{L('Print', 'அச்சிடு')}</button>
      <button type="button" className={cls} onClick={() => run(pdf)}>PDF</button>
      <button type="button" className={cls} onClick={() => run(excel)}>Excel</button>
      {note && <span className="sub">{note}</span>}
    </span>
  );
}
