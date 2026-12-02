import React, { useState } from 'react';

// A button that asks once more before acting: the first press arms it, the second confirms; leaving it disarms it.
export function ConfirmButton({ label, confirmLabel, onConfirm }) {
  const [armed, setArmed] = useState(false);
  return (
    <button type="button" className="btn sm ac-danger" onBlur={() => setArmed(false)}
      onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>
      {armed ? confirmLabel : label}
    </button>
  );
}
