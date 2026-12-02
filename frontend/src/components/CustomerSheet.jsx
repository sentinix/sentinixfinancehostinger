import React from 'react';
import { api } from '../api/client.js';
import { formData } from '../utils/format.js';

// Add a customer (a shop) without starting a chit. Nothing is required: fill in what you know. Used by the + buttons on Give amount and Masters.
// onAdded(memberId) runs once the new customer is saved and the screen data has refreshed.
export default function CustomerSheet({ ctx, onAdded }) {
  const { data, act, closeSheet } = ctx;
  const submit = async e => {
    e.preventDefault();
    const res = await act(() => api('/members', 'POST', formData(e)), 'Customer added');
    if (res) { closeSheet(); if (onAdded && res.memberId) onAdded(res.memberId); }
  };
  return (
    <>
      <h2>Add a customer</h2>
      <form className="grid" style={{ gap: 12 }} onSubmit={submit}>
        <label className="field">Shop name<input type="text" name="name" autoFocus /></label>
        <label className="field">Owner<input type="text" name="owner" /></label>
        <label className="field">Mobile<input type="text" name="phone" inputMode="numeric" /></label>
        <label className="field">Shop number<input type="text" name="shopNo" placeholder="VA-214" /></label>
        <label className="field">Block<select name="blockId"><option value="">No block</option>{data.blocks.filter(b => !b.archived).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <div className="acts"><button className="btn pri" style={{ flex: 1 }}>Add customer</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      </form>
    </>
  );
}
