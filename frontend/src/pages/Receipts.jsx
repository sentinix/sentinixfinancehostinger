import React from 'react';
import { Head, ScopeNote } from '../components/parts.jsx';
import ReceiptHistory from '../thandal/ReceiptHistory.jsx';

// Every Thandal receipt, today and earlier, with Edit and Delete. Kept apart from Collect so that screen is only for collecting.
export default function Receipts({ ctx }) {
  const { L } = ctx;
  return (
    <>
      <Head title={L('Receipt history', 'ரசீது வரலாறு')} sub="Every receipt, today and earlier. Search by shop or receipt number, pick the dates, and correct or delete a wrong one." />
      <ScopeNote ctx={ctx} />
      <ReceiptHistory ctx={ctx} />
    </>
  );
}
