import React, { useState } from 'react';

// A part of a screen that is one tap away: a line with an arrow, and what is under it. open: starts open.
export default function MoreFold({ title, open = false, children }) {
  const [on, setOn] = useState(open);
  return <><button type="button" className="cm-more" aria-expanded={on} onClick={() => setOn(!on)}>{on ? '▾' : '▸'} {title}</button>{on && children}</>;
}
