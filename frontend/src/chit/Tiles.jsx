import React from 'react';

// The figures at the top of a Chit screen: a small label over a big number. `className` colours the number (pos / neg).
export const Tile = ({ label, value, className = '' }) => <div className="tile"><span>{label}</span><b className={className}>{value}</b></div>;
export const Tiles = ({ children }) => <div className="tiles">{children}</div>;
