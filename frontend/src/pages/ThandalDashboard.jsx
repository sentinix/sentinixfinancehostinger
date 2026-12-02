import React from 'react';
import { Head, ScopeNote } from '../components/parts.jsx';
import ThandalFigures from '../thandal/ThandalFigures.jsx';

// Thandal dashboard: the whole business in figures, not just today.
export default function ThandalDashboard({ ctx }) {
  return (
    <>
      <Head title="Dashboard" sub="Thandal · whole figures across every loan" />
      <ScopeNote ctx={ctx} />
      <ThandalFigures ctx={ctx} />
    </>
  );
}
