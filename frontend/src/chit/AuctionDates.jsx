import React, { useRef } from 'react';
import { changeDate, dateText, datesProblem, followFrom, isPattern, ordinal, scheduleDates } from './chitBook.js';

// The date of every auction of a group, each one editable (f.dates: null while they follow the auction day). A date moved past the next one is a pause: the later months follow
// it, one a month on its day; a date changed before the next one changes alone, with a button to bring the later ones along.
export default function AuctionDates({ L, f, put, open }) {
  const dates = scheduleDates(f), own = !isPattern(f), problem = datesProblem(f, L), at = useRef(null);
  if (!dates.length) return null;
  const last = dates.length, touched = touchedRow(at.current, dates);
  const change = (i, value) => { const from = at.current && at.current.i === i ? at.current : { dates, startDate: f.startDate }; put(changeDate(from, i, value)); };
  return (
    <details className="gw-dates" open={open}>
      <summary>{L(`Auction dates (${last})`, `ஏல தேதிகள் (${last})`)} <span className="sub">{dateText(dates[0]) || '—'} {L('to', 'முதல்')} {dateText(dates[last - 1]) || '—'}</span></summary>
      <p className="sub">{L('Change any date to match your book. If the chit was stopped for some months, change the first date after the break: the months after it follow by themselves.', 'உங்கள் கணக்குப் புத்தகத்தின்படி எந்த தேதியையும் மாற்றலாம். சீட்டு சில மாதங்கள் நின்றிருந்தால், இடைவெளிக்குப் பின் வரும் முதல் தேதியை மாற்றுங்கள்: அதன் பின் வரும் மாதங்கள் தானாக மாறும்.')}</p>
      <ol>{dates.map((d, i) => { const n = i + 1, follow = touched === i && n < last && !problem && followFrom(dates, i).join() !== dates.join();
        return <li key={i}><label><span>{L(`Month ${n}`, `மாதம் ${n}`)}</span><input type="date" value={d} onFocus={() => { at.current = { i, dates, startDate: f.startDate }; }} onChange={e => change(i, e.target.value)} /></label>
          {follow && <button type="button" className="btn sm quiet" onClick={() => put({ dates: followFrom(dates, i) })}>{L(`Move ${n + 1 === last ? `month ${last}` : `months ${n + 1} to ${last}`} to the ${ordinal(Number(d.slice(8)))} too`, `மாதம் ${n + 1 === last ? last : `${n + 1} முதல் ${last} வரை`} ${Number(d.slice(8))}-ஆம் தேதிக்கு மாற்று`)}</button>}</li>; })}</ol>
      {problem && <p className="neg" role="alert">{problem}</p>}
      {own && <button type="button" className="btn sm quiet" onClick={() => { at.current = null; put({ dates: null }); }}>{L(`Back to the ${ordinal(f.auctionDay)} of every month`, `ஒவ்வொரு மாதமும் ${f.auctionDay}-ஆம் தேதிக்குத் திரும்பு`)}</button>}
    </details>
  );
}
// The row being edited, once its date is no longer what it was.
function touchedRow(a, dates) { return a && a.dates[a.i] !== dates[a.i] ? a.i : -1; }
