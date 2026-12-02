import React, { useState } from 'react';

// Deleted (reversed) entries stay on record but are hidden until asked for: returns the entries to show and a "Show deleted (n)" / "Hide deleted" button
// (nothing when none is deleted).
export function useDeleted(list, L = en => en) {
  const [show, setShow] = useState(false);
  const gone = list.filter(x => x.status === 'reversed').length;
  const shown = show ? list : list.filter(x => x.status !== 'reversed');
  const toggle = gone > 0 ? <button type="button" className="btn sm ghost" onClick={() => setShow(v => !v)}>{show ? L('Hide deleted', 'நீக்கியவற்றை மறை') : L(`Show deleted (${gone})`, `நீக்கியவை (${gone})`)}</button> : null;
  return { shown, toggle };
}
