const round2 = (value) => Number(Number(value || 0).toFixed(2));

function calculateFarmerPeriodAmounts({ milkQuantity, milkPrice, igipande, avance, ibindi }) {
  const quantity = Number(milkQuantity || 0);
  const price = Number(milkPrice || 0);
  const grossAmount = round2(quantity * price);
  const ejoheza = round2(quantity > 0 ? quantity * 50 : 0);
  const otherDeductions = round2(Number(igipande || 0) + Number(avance || 0) + Number(ibindi || 0));
  return {
    grossAmount,
    adjustments: 0,
    openingDebt: 0,
    newDebt: 0,
    carryForwardUnpaid: 0,
    debtRepayment: 0,
    remainingDebt: 0,
    ejoheza,
    netPayable: round2(grossAmount - otherDeductions - ejoheza),
  };
}

module.exports = { calculateFarmerPeriodAmounts };
