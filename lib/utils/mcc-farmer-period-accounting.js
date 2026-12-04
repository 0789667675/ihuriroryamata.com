const round2 = (value) => Number(Number(value || 0).toFixed(2));

function calculateFarmerPeriodAmounts({
  milkQuantity,
  milkPrice,
  transportRatePerLiter = 0,
  igipande,
  avance,
  ibindi,
}) {
  const quantity = Number(milkQuantity || 0);
  const price = milkPrice === null || milkPrice === undefined || milkPrice === ''
    ? null
    : Number(milkPrice);
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw Object.assign(new Error('Milk quantity must be a non-negative number.'), { code: 'INVALID_FARMER_PERIOD_QUANTITY' });
  }
  if (quantity > 0 && (!Number.isFinite(price) || price <= 0)) {
    throw Object.assign(new Error('A valid MCC farmer milk price is required for positive litres.'), {
      statusCode: 409,
      code: 'MCC_FARMER_PRICE_UNAVAILABLE',
    });
  }
  if (price !== null && (!Number.isFinite(price) || price < 0)) {
    throw Object.assign(new Error('Milk price must be a non-negative number.'), { code: 'INVALID_FARMER_PERIOD_PRICE' });
  }
  const deductions = [igipande, avance, ibindi].map((value) => Number(value || 0));
  if (deductions.some((amount) => !Number.isFinite(amount) || amount < 0)) {
    throw Object.assign(new Error('Farmer deductions must be non-negative amounts.'), { code: 'INVALID_FARMER_PERIOD_DEDUCTION' });
  }
  const resolvedPrice = price === null ? 0 : price;
  const transportRate = Number(transportRatePerLiter || 0);
  if (!Number.isFinite(transportRate) || transportRate < 0) {
    throw Object.assign(new Error('Transport rate must be a non-negative amount per litre.'), {
      code: 'INVALID_FARMER_PERIOD_TRANSPORT_RATE',
    });
  }
  const grossAmount = round2(quantity * resolvedPrice);
  const transportAmount = round2(quantity * transportRate);
  const ejoheza = round2(quantity > 0 ? quantity * 50 : 0);
  const otherDeductions = round2(deductions[0] + deductions[1] + deductions[2]);
  return {
    grossAmount,
    adjustments: 0,
    openingDebt: 0,
    newDebt: 0,
    carryForwardUnpaid: 0,
    debtRepayment: 0,
    remainingDebt: 0,
    transportRatePerLiter: transportRate,
    transportAmount,
    ejoheza,
    netPayable: round2(grossAmount - otherDeductions - ejoheza - transportAmount),
  };
}

const MATERIAL_NUMERIC_FIELDS = [
  'ownerUserId',
  'mccCollectorId',
  'mccFarmerId',
  'milkQuantity',
  'milkPrice',
  'transportRatePerLiter',
  'transportAmount',
  'grossAmount',
  'adjustments',
  'igipande',
  'avance',
  'ibindi',
  'openingDebt',
  'newDebt',
  'carryForwardUnpaid',
  'debtRepayment',
  'remainingDebt',
  'ejoheza',
  'netPayable',
];

const MATERIAL_TEXT_FIELDS = [
  'farmerCode',
  'farmerName',
  'nationalId',
  'phone',
  'bankName',
  'accountNumber',
  'paymentMethod',
  'paymentReference',
  'remarks',
  'eligibilityStatus',
  'exclusionReason',
];

function hasMaterialFarmerPeriodChanges(previous, next) {
  return MATERIAL_NUMERIC_FIELDS.some((field) => Number(previous[field] || 0) !== Number(next[field] || 0))
    || MATERIAL_TEXT_FIELDS.some((field) => String(previous[field] || '') !== String(next[field] || ''));
}

function filterRecordedFarmerPeriodEntries(entries) {
  const byFarmer = new Map();
  for (const entry of entries || []) {
    const farmerId = Number(entry.mccFarmerId ?? entry.mcc_farmer_id);
    if (!Number.isSafeInteger(farmerId) || farmerId <= 0) continue;
    const quantity = entry.milkQuantity ?? entry.milk_quantity;
    if (quantity === null || quantity === undefined || quantity === '') continue;
    byFarmer.set(farmerId, entry);
  }
  return Array.from(byFarmer.values());
}

module.exports = {
  calculateFarmerPeriodAmounts,
  filterRecordedFarmerPeriodEntries,
  hasMaterialFarmerPeriodChanges,
};
