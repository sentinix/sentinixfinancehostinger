// Where the money for a payout is (GET /chit/funds): how much of a payment is more than the group's own collection, and how much is more than the company's overall funds.
export function fundsShortfalls(funds, payPaise) {
  if (!funds || !(payPaise > 0)) return { overGroupPaise: 0, overCompanyPaise: 0 };
  return { overGroupPaise: Math.max(0, payPaise - funds.group.availablePaise), overCompanyPaise: Math.max(0, payPaise - funds.company.availablePaise) };
}
