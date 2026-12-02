import React, { useEffect, useState } from 'react';

// Input that saves when you leave the field or press Enter.
export function Field({ value, onCommit, type = 'text', ...rest }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  return (
    <input type={type} value={v} onChange={e => setV(e.target.value)}
      onBlur={() => String(v) !== String(value ?? '') && onCommit(v)}
      onKeyDown={e => e.key === 'Enter' && e.target.blur()} {...rest} />
  );
}

// Delete button that asks once before acting.
export function ConfirmButton({ label, confirmLabel, onConfirm }) {
  const [armed, setArmed] = useState(false);
  return (
    <button type="button" className="btn sm ac-danger" onBlur={() => setArmed(false)}
      onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>
      {armed ? confirmLabel : label}
    </button>
  );
}
