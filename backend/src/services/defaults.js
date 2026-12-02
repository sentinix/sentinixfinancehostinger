// What a brand-new database starts with: business settings and masters (blocks, collectors, payment modes,
// schemes), all editable in Masters and Options. No members, chits or payments: the app holds only real data.

function makeChit(id, memberId, s) {
  const deduction = s.amount * s.deductionPct / 100;
  return { id, memberId, schemeId: s.id, schemeName: s.name, amount: s.amount, days: s.days, daily: s.amount / s.days,
    deductionPct: s.deductionPct, deduction, handover: s.amount - deduction, handoverDate: null, startDate: null, closed: false };
}

const startingData = () => ({
  settings: { lateFee: 10, deductionPct: 10, prefix: 'NF', receiptNo: 1000, business: 'Nellai Fruits' },
  collectors: ['Selvam', 'Karthik', 'Prabhu'],
  modes: ['Cash', 'UPI'],
  blocks: [['Vegetable A', 'VA', 'Selvam'], ['Vegetable B', 'VB', 'Selvam'], ['Vegetable C', 'VC', 'Karthik'], ['Fruit', 'FR', 'Karthik'], ['Flower', 'FL', 'Prabhu']]
    .map((b, i) => ({ id: 'b' + (i + 1), name: b[0], code: b[1], collector: b[2] })),
  schemes: [['Malli 10,000', 10000], ['Thakkali 20,000', 20000], ['Vazhai 50,000', 50000], ['Maambazham 1 Lakh', 100000]]
    .map((s, i) => ({ id: 's' + (i + 1), name: s[0], amount: s[1], days: 100, deductionPct: 10 })),
  members: [], chits: [], payments: [], dayClose: {}
});

module.exports = { startingData, makeChit };
