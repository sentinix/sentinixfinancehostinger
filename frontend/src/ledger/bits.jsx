import React from 'react';
import { inr, moduleText } from './text.js';

// Small pieces every tab of the ledger uses. The module is always named in words beside its colour.
export const Mod = ({ L, m }) => <span className={'cl-mod cl-' + m}>{moduleText(L, m)}</span>;
export const Fig = ({ label, value, tone = '', sub, children }) => <div className="tile cl-tile"><span>{label}</span><b className={tone}>{typeof value === 'number' ? inr(value) : value}</b>{sub && <small>{sub}</small>}{children}</div>;
// How much of a figure is Chit and how much is Finance, under it, when both are shown.
export const Split = ({ L, f, chit, finance }) => (f === 'all' ? `${L('Chit', 'சீட்டு')} ${inr(chit)} · ${L('Finance', 'நிதி')} ${inr(finance)}` : '');
