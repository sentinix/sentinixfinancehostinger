import React from 'react';
import { duesFigures } from './duesView.js';

// The six dues figures in the same words on every screen (see duesView.js). `f` carries the figures; `note` explains what the advance is when it is not zero.
export default function DuesFigures({ f, L = en => en, min = 150 }) {
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: 8, margin: '6px 0' }}>
        {duesFigures(L, f).map(x => <div key={x.key} className="tile" style={{ minWidth: 0 }}><span>{x.label}</span><b className={x.tone || ''}>{x.value}</b>{x.sub ? <span className="sub" style={{ textTransform: 'none', letterSpacing: 0 }}>{x.sub}</span> : null}</div>)}
      </div>
      {f.advanceBalancePaise > 0 && f.grossOverduePaise > 0 && <p className="note" style={{ margin: '0 0 6px' }}>{L('An advance pays an earlier short month of the same group on its own (shown in the entries as "Applied to month N shortage"). What is left here is an advance in another group, or a move someone deleted.', 'முன்பணம் அதே குழுவின் முந்தைய குறைவு மாதத்துக்கு தானாக ஒதுக்கப்படும் ("மாதம் N குறைவுக்கு ஒதுக்கப்பட்டது"). இங்கு மீதமிருப்பது வேறு குழுவின் முன்பணம், அல்லது நீக்கப்பட்ட மாற்றம்.')}</p>}
    </div>
  );
}
