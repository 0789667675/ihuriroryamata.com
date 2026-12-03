const defaultRepository = require('../repositories/reportRepository.js');
const { isIsoDate } = require('./milk-service.js');
const { getAccountingDate, getAccountingDateParts, getAccountingHalfForDay, getCurrentAccountingPeriod, getHalfMonthDateRange, getMonthDateRange } = require('../utils/accounting-period.js');
const { isUkweziPaymentEligible } = require('../utils/ukwezi-payment-eligibility.js');

const roundAmount = (value) => Number(Number(value || 0).toFixed(2));
const formatDate = (date) => getAccountingDate(date);
const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });
const isMissingSettlementSchema = (error) => error?.code === '42P01'
  || (error?.code === '42703' && /\br\.(?:period_start|period_end)\b/i.test(String(error.message || '')));

const getPeriodRange = ({ periodType, month, year, startDate, endDate, now = new Date() }) => {
  const today = getAccountingDateParts(now);
  const effectiveMonth = month || today.month;
  const effectiveYear = year || today.year;
  const isHalfMonth = ['first-half', 'firsthalf', 'fifteen', 'second-half', 'secondhalf'].includes(periodType);
  if (startDate && endDate && !isHalfMonth) return [startDate, endDate];
  if (periodType === 'daily') {
    const date = getAccountingDate(now);
    return [date, date];
  }
  if (['first-half', 'firsthalf', 'fifteen'].includes(periodType)) {
    if (month && year) {
      const range = getHalfMonthDateRange(effectiveYear, effectiveMonth, 'first-half');
      return [range.startDate, range.endDate];
    }
    const range = month || year
      ? getHalfMonthDateRange(effectiveYear, effectiveMonth, getAccountingHalfForDay(today.day))
      : getCurrentAccountingPeriod(now);
    return [range.startDate, range.endDate];
  }
  if (['second-half', 'secondhalf'].includes(periodType)) {
    const range = getHalfMonthDateRange(effectiveYear, effectiveMonth, 'second-half');
    return [range.startDate, range.endDate];
  }
  if (['current-half', 'currenthalf', 'current'].includes(periodType) || (!periodType && !month && !year)) {
    const range = getCurrentAccountingPeriod(now);
    return [range.startDate, range.endDate];
  }
  if (periodType === 'yearly') return [`${effectiveYear}-01-01`, `${effectiveYear}-12-31`];
  const range = getMonthDateRange(effectiveYear, effectiveMonth);
  return [range.startDate, range.endDate];
};

const normalizeFilters = (query = {}) => {
  const monthValue = Number(query.month) || null;
  const yearValue = Number(query.year) || null;
  const farmerId = query.farmerId ? Number(query.farmerId) : null;
  const month = monthValue && (monthValue < 1 || monthValue > 12) ? null : monthValue;
  const year = yearValue && (yearValue < 2000 || yearValue > 2100) ? null : yearValue;
  if (query.farmerId && (!Number.isSafeInteger(farmerId) || farmerId <= 0)) throw badRequest('Invalid farmerId.');
  const collectionCenter = query.collectionCenter || query.center || null;
  return {
    month,
    year,
    farmerId,
    collectionCenter: typeof collectionCenter === 'string' ? collectionCenter.trim() : null,
    periodType: String(query.periodType || query.type || 'monthly').trim().toLowerCase(),
    sortBy: ['name', 'volume', 'payable'].includes(query.sortBy) ? query.sortBy : null,
    sortDirection: query.sortDirection === 'asc' ? 'asc' : 'desc',
    startDate: query.startDate || null,
    endDate: query.endDate || null,
  };
};

const sortAccountingRows = (rows, sortBy, sortDirection) => {
  if (!sortBy) return rows;
  const multiplier = sortDirection === 'asc' ? 1 : -1;
  const numericValue = (row) => sortBy === 'volume' ? Number(row.totalVolume ?? row.actualVolume ?? 0) : Number(row.netAmount ?? row.collectorPayable ?? 0);
  return [...rows].sort((left, right) => {
    if (sortBy === 'name') {
      const leftName = String(left.farmerName || left.name || '').trim().toLocaleLowerCase();
      const rightName = String(right.farmerName || right.name || '').trim().toLocaleLowerCase();
      return leftName.localeCompare(rightName) * multiplier || Number(left.farmerId || left.collectorUserId || 0) - Number(right.farmerId || right.collectorUserId || 0);
    }
    const leftValue = numericValue(left);
    const rightValue = numericValue(right);
    return (leftValue - rightValue) * multiplier || Number(left.farmerId || left.collectorUserId || 0) - Number(right.farmerId || right.collectorUserId || 0);
  });
};

const hasValidSaccoAccount = (farmer) => {
  const acc = String(farmer?.accountNumber ?? farmer?.account_number ?? '').trim();
  return Boolean(acc) && !['N/A', 'NA'].includes(acc.toUpperCase()) && acc.length >= 4;
};

const getFarmerNetPayable = (farmer) => Number(farmer.netAmount
  ?? (Number(farmer.grossAmount || 0) - Number(farmer.totalDeductions || 0) - Number(farmer.totalTransport || 0)));
const hasEligibleSaccoPayment = (farmer) => hasValidSaccoAccount(farmer)
  && isUkweziPaymentEligible(getFarmerNetPayable(farmer));

const calculateCollectorBalanceSheet = async ({ collectorUserId, farmerOwnerUserId = collectorUserId, farmerCollectorUserId, centerFilter = null, rangeStart, rangeEnd, farmerTotals, defaultPricePerLiter = 0, ejohezaAccountingHistory = [], repository }) => {
  const farmerCollectorFilter = farmerCollectorUserId === undefined ? collectorUserId : farmerCollectorUserId;
  const eligibleFarmerTotals = (farmerTotals || []).filter((farmer) => Number(farmer.totalVolume || 0) > 0);
  const entries = await repository.getCollectorEntries({ ownerUserId: collectorUserId, startDate: rangeStart, endDate: rangeEnd });
  const dailyEntries = [...new Map(entries.map((entry) => [String(entry.date).slice(0, 10), entry])).values()];
  const pricedEntries = await Promise.all(dailyEntries.map(async (entry) => {
    const savedPrice = Number(entry.pricePerLiter || 0);
    const historic = entry.priceResolved || savedPrice > 0
      ? savedPrice
      : Number((await repository.getCollectorPriceAtDate({ ownerUserId: collectorUserId, date: entry.date }))?.pricePerLiter || 0);
    const effectiveLiters = entry.status === 'cancelled'
      ? 0
      : Number(entry.validVolumeLiters ?? entry.effectiveVolumeLiters ?? entry.volumeLiters ?? 0);
    const hasPrice = Number.isFinite(historic) && historic > 0;
    return {
      ...entry,
      effectiveLiters,
      pricePerLiter: hasPrice ? historic : null,
      grossAmount: effectiveLiters <= 0 ? 0 : hasPrice ? roundAmount(effectiveLiters * historic) : null,
    };
  }));
  const farmerRows = eligibleFarmerTotals.length
    ? eligibleFarmerTotals
    : (farmerTotals || []).filter((farmer) => Number(farmer.totalVolume || 0) > 0) || await repository.getFarmerTotals({
      ownerUserId: farmerOwnerUserId,
      rangeStart,
      rangeEnd,
      centerFilter: null,
      farmerId: null,
      collectorUserId: farmerCollectorFilter,
      defaultPricePerLiter,
      ejohezaAccountingHistory,
    });
  const farmerMilkValueIsComplete = farmerRows.every((farmer) => farmer.milkValueComplete !== false);
  const farmerMilkValue = farmerMilkValueIsComplete
    ? roundAmount(farmerRows.reduce((sum, farmer) => sum + Number(farmer.grossAmount || 0), 0))
    : null;
  const collectorFarmerDeductions = roundAmount(farmerRows.reduce((sum, farmer) => sum + Number(farmer.totalDeductions || 0), 0));
  const collectorFarmerEjoheza = roundAmount(farmerRows.reduce((sum, farmer) => sum + Number(farmer.ejohezaDeductions || 0), 0));
  const collectorFarmerOtherDeductions = roundAmount(farmerRows.reduce((sum, farmer) => {
    const otherDeductions = farmer.otherDeductions ?? Math.max(
      0,
      Number(farmer.totalDeductions || 0) - Number(farmer.ejohezaDeductions || 0)
    );
    return sum + Number(otherDeductions || 0);
  }, 0));
  const collectorTransportIsComplete = farmerRows.every((farmer) => farmer.transportIsComplete !== false);
  const collectorFarmerTransport = collectorTransportIsComplete
    ? roundAmount(farmerRows.reduce((sum, farmer) => sum + Number(farmer.totalTransport || 0), 0))
    : null;
  const collectorFarmerPayable = farmerMilkValueIsComplete && collectorTransportIsComplete
    ? roundAmount(farmerRows.reduce((sum, farmer) => sum + Number(
      farmer.netAmount ?? (Number(farmer.grossAmount || 0) - Number(farmer.totalDeductions || 0) - Number(farmer.totalTransport || 0))
    ), 0))
    : null;
  const validByDate = await repository.getFarmerValidLitersByDate({ ownerUserId: farmerOwnerUserId, collectorUserId: farmerCollectorFilter, centerFilter, rangeStart, rangeEnd });
  const farmerTotalsByDate = repository.getFarmerValidTotalsByDate
    ? await repository.getFarmerValidTotalsByDate({ ownerUserId: farmerOwnerUserId, collectorUserId: farmerCollectorFilter, centerFilter, rangeStart, rangeEnd })
    : new Map([...validByDate].map(([date, validLiters]) => [date, { validLiters, originalLiters: validLiters, lostLiters: 0 }]));
  let collectorOriginalLiters = 0;
  let collectorLostLiters = 0;
  let collectorEffectiveLiters = 0;
  let collectorGrossAmount = 0;
  let collectorFarmersValidLiters = 0;
  let collectorSurplusLiters = 0;
  let collectorPriceIsComplete = true;
  const ownerEntriesByDate = new Map(pricedEntries.map((entry) => [String(entry.date).slice(0, 10), entry]));
  const accountingDates = new Set([...ownerEntriesByDate.keys(), ...farmerTotalsByDate.keys()]);
  for (const date of accountingDates) {
    const entry = ownerEntriesByDate.get(date);
    const farmerDay = farmerTotalsByDate.get(date) || {};
    const ownerLiters = Number(entry?.effectiveLiters || 0);
    const farmerLiters = Number(validByDate.get(date) ?? farmerDay.validLiters ?? 0);
    collectorOriginalLiters += Number(entry?.originalVolumeLiters ?? entry?.volumeLiters ?? 0);
    collectorLostLiters += Number(entry?.status === 'cancelled'
      ? entry.originalVolumeLiters ?? entry.volumeLiters ?? 0
      : entry?.lostVolumeLiters || 0) + Number(farmerDay.lostLiters || 0);
    collectorEffectiveLiters += ownerLiters;
    collectorFarmersValidLiters += farmerLiters;
    collectorSurplusLiters += Math.max(0, ownerLiters - farmerLiters);
    if (ownerLiters > 0 && entry?.grossAmount == null) collectorPriceIsComplete = false;
    else collectorGrossAmount += Number(entry?.grossAmount || 0);
  }
  collectorOriginalLiters = roundAmount(collectorOriginalLiters);
  collectorLostLiters = roundAmount(collectorLostLiters);
  collectorEffectiveLiters = roundAmount(collectorEffectiveLiters);
  collectorGrossAmount = roundAmount(collectorGrossAmount);
  collectorFarmersValidLiters = roundAmount(collectorFarmersValidLiters);
  collectorSurplusLiters = roundAmount(collectorSurplusLiters);
  const hasCollectorPrice = collectorPriceIsComplete;
  const calculatedCollectorPrice = collectorEffectiveLiters > 0
    ? Number((collectorGrossAmount / collectorEffectiveLiters).toFixed(2))
    : Number(pricedEntries[pricedEntries.length - 1]?.pricePerLiter || 0);
  const collectorGross = hasCollectorPrice ? collectorGrossAmount : null;
  const collectorPricePerLiter = hasCollectorPrice ? calculatedCollectorPrice : null;
  const collectorSurplusAmount = hasCollectorPrice && farmerMilkValueIsComplete
    ? roundAmount(collectorGrossAmount - farmerMilkValue)
    : null;
  const { exclusions: ejohezaExclusions, collectorSnapshots } = defaultRepository.normalizeAccountingHistory(
    ejohezaAccountingHistory,
    { rangeStart, rangeEnd }
  );
  const closedCollectorPeriods = ejohezaExclusions.filter((period) => ['closure', 'unavailable'].includes(period.historyType)
    && (period.collectorUserId == null || period.collectorUserId === Number(collectorUserId)) && period.farmerId === null);
  const collectorClosedLiters = roundAmount(pricedEntries
    .filter((entry) => closedCollectorPeriods.some((period) => {
      const date = String(entry.date).slice(0, 10);
      return date >= period.periodStart && date <= period.periodEnd;
    }))
    .reduce((sum, entry) => sum + Number(entry.effectiveLiters || 0), 0));
  const collectorSnapshotRows = collectorSnapshots.filter((snapshot) => snapshot.collectorUserId === Number(collectorUserId));
  const savedCollectorEjohezaLiters = roundAmount(collectorSnapshotRows.reduce((sum, snapshot) => sum + snapshot.liters, 0));
  const savedCollectorEjohezaAmount = roundAmount(collectorSnapshotRows.reduce((sum, snapshot) => sum + snapshot.amount, 0));
  const ejohezaEligibleLiters = roundAmount(Math.max(0, collectorEffectiveLiters - collectorClosedLiters));
  const ejohezaReviewLiters = roundAmount(Math.max(0, collectorClosedLiters - savedCollectorEjohezaLiters));
  const appliedCollectorEjohezaAmount = roundAmount(ejohezaEligibleLiters * 50 + savedCollectorEjohezaAmount);
  const collectorEjohezaAmount = ejohezaReviewLiters > 0 && appliedCollectorEjohezaAmount === 0
    ? null
    : appliedCollectorEjohezaAmount;
  const historicalEjohezaReviewAmount = roundAmount(ejohezaReviewLiters * 50);
  const ejohezaCalculationStatus = historicalEjohezaReviewAmount > 0
    ? 'HISTORICAL_REVIEW_REQUIRED'
    : 'CALCULATED';
  const nyirayoMilkValue = collectorGross;
  const farmersMilkValue = farmerMilkValue;
  const nyirayoBaseDifference = collectorSurplusAmount;
  const transportAmount = collectorFarmerTransport;
  const farmerDeductions = collectorFarmerDeductions;
  const farmerOtherDeductions = collectorFarmerOtherDeductions;
  const retainedNoAccountFarmerAmount = (farmerMilkValueIsComplete && collectorTransportIsComplete)
    ? roundAmount(farmerRows.filter((farmer) => !hasEligibleSaccoPayment(farmer)).reduce((sum, f) => {
        const net = getFarmerNetPayable(f);
        return sum + Math.max(0, net);
      }, 0))
    : null;
  const unaccountedFarmersPool = retainedNoAccountFarmerAmount;
  const nyirayoOperationalMargin = (nyirayoBaseDifference !== null && collectorTransportIsComplete)
    ? roundAmount(nyirayoBaseDifference + (collectorFarmerTransport || 0) + farmerOtherDeductions - appliedCollectorEjohezaAmount)
    : null;
  const nyirayoTotalAfterOperations = (nyirayoOperationalMargin !== null && retainedNoAccountFarmerAmount !== null)
    ? roundAmount(nyirayoOperationalMargin + retainedNoAccountFarmerAmount)
    : null;
  const farmerTransportTotal = collectorFarmerTransport;
  const farmerDeductionsTotal = collectorFarmerDeductions;
  const farmerPayableTotal = collectorFarmerPayable;
  const accountRoutedPayable = (farmerMilkValueIsComplete && collectorTransportIsComplete)
    ? roundAmount(farmerRows.filter(hasEligibleSaccoPayment).reduce((sum, farmer) => {
        return sum + Math.max(0, getFarmerNetPayable(farmer));
      }, 0))
    : null;
  const ownerListRoutedPayable = retainedNoAccountFarmerAmount;
  const nyirayoRecordedMilkValue = nyirayoMilkValue;
  const farmersComparisonMilkValue = farmersMilkValue;
  const nyirayoMilkDifference = nyirayoBaseDifference;
  const nyirayoTransportAmount = transportAmount;
  const nyirayoDeductionsAmount = farmerOtherDeductions;
  const nyirayoOwnAccountingBalance = nyirayoOperationalMargin;
  const ownerNameListFarmerSettlementAmount = retainedNoAccountFarmerAmount;
  const nyirayoTotalWithOwnerList = nyirayoTotalAfterOperations;
  const collectorPayableFromBreakdown = collectorSurplusAmount !== null && collectorTransportIsComplete
    ? roundAmount(collectorSurplusAmount + collectorFarmerTransport - appliedCollectorEjohezaAmount)
    : null;
  const collectorPayable = collectorPayableFromBreakdown;
  const settlementTotal = collectorFarmerPayable !== null && collectorPayable !== null
    ? roundAmount(collectorFarmerPayable + collectorPayable + collectorFarmerDeductions + appliedCollectorEjohezaAmount)
    : null;
  const accountingMissingInputs = [];
  if (!hasCollectorPrice) accountingMissingInputs.push('owner_historical_price');
  if (!farmerMilkValueIsComplete) accountingMissingInputs.push('farmer_historical_price');
  if (!collectorTransportIsComplete) accountingMissingInputs.push('farmer_transport_snapshot');
  const isReconciled = collectorGross !== null && settlementTotal !== null
    ? Math.abs(collectorGross - settlementTotal) <= 0.01
    : null;

  return {
    collectorUserId,
    rangeStart,
    rangeEnd,
    farmerTotals: farmerRows,
    entries: pricedEntries,
    hasCollectorPrice,
    accountingComplete: accountingMissingInputs.length === 0,
    accountingMissingInputs,
    collectorOriginalLiters,
    collectorLostLiters,
    collectorEffectiveLiters,
    collectorGross,
    collectorPricePerLiter,
    collectorFarmersValidLiters,
    collectorSurplusLiters,
    collectorSurplusAmount,
    collectorFarmerMilkValue: farmerMilkValue,
    collectorTotalFarmersPayable: collectorFarmerPayable,
    collectorFarmerPayable,
    collectorFarmerDeductions,
    collectorFarmerOtherDeductions,
    collectorFarmerEjoheza,
    collectorFarmerTransport,
    collectorTransportIsComplete,
    collectorEjohezaAmount,
    collectorEjohezaLiters: ejohezaEligibleLiters + savedCollectorEjohezaLiters,
    historicalEjohezaReviewAmount,
    ejohezaCalculationStatus,
    collectorPayable,
    collectorPayableFromBreakdown,
    settlementTotal,
    isReconciled,
    nyirayoMilkValue,
    farmersMilkValue,
    nyirayoBaseDifference,
    transportAmount,
    farmerDeductions,
    farmerOtherDeductions,
    retainedNoAccountFarmerAmount,
    unaccountedFarmersPool,
    nyirayoOperationalMargin,
    nyirayoTotalAfterOperations,
    farmerTransportTotal,
    farmerDeductionsTotal,
    farmerPayableTotal,
    accountRoutedPayable,
    ownerListRoutedPayable,
    nyirayoRecordedMilkValue,
    farmersComparisonMilkValue,
    nyirayoMilkDifference,
    nyirayoTransportAmount,
    nyirayoDeductionsAmount,
    nyirayoOwnAccountingBalance,
    ownerNameListFarmerSettlementAmount,
    nyirayoTotalWithOwnerList,
  };
};

const projectSettlementRow = ({ sheet, profile }) => ({
  name: profile.name,
  role: 'collector',
  nationalId: profile.nationalId || profile.national_id || null,
  accountNumber: profile.accountNumber || profile.account_number || null,
  phone: profile.phone || null,
  actualVolume: sheet.collectorEffectiveLiters,
  originalVolume: sheet.collectorOriginalLiters,
  lostVolume: sheet.collectorLostLiters,
  pricePerLiter: sheet.collectorPricePerLiter,
  farmersValidLiters: sheet.collectorFarmersValidLiters,
  grossAmount: sheet.collectorGross,
  collectorGross: sheet.collectorGross,
  collectorEffectiveLiters: sheet.collectorEffectiveLiters,
  collectorFarmerMilkValue: sheet.collectorFarmerMilkValue,
  collectorTotalFarmersPayable: sheet.collectorFarmerPayable,
  collectorFarmerPayable: sheet.collectorFarmerPayable,
  collectorFarmerDeductions: sheet.collectorFarmerDeductions,
  collectorFarmerTransport: sheet.collectorFarmerTransport,
  ejohezaDeductions: sheet.collectorEjohezaAmount,
  ejohezaEligibleLiters: sheet.collectorEjohezaLiters,
  historicalEjohezaReviewAmount: sheet.historicalEjohezaReviewAmount,
  ejohezaCalculationStatus: sheet.ejohezaCalculationStatus,
  collectorSurplusLiters: sheet.collectorSurplusLiters,
  collectorSurplusAmount: sheet.collectorSurplusAmount,
  collectorPayable: sheet.collectorPayable,
  collectorPayableFromBreakdown: sheet.collectorPayableFromBreakdown,
  isReconciled: sheet.isReconciled,
  settlementTotal: sheet.settlementTotal,
  farmerDeductions: sheet.collectorFarmerOtherDeductions,
  farmerOtherDeductions: sheet.collectorFarmerOtherDeductions,
  farmerEjoheza: sheet.collectorFarmerEjoheza,
  farmerTransport: sheet.collectorFarmerTransport,
  nyirayoMilkValue: sheet.nyirayoMilkValue,
  farmersMilkValue: sheet.farmersMilkValue,
  nyirayoBaseDifference: sheet.nyirayoBaseDifference,
  transportAmount: sheet.transportAmount,
  retainedNoAccountFarmerAmount: sheet.retainedNoAccountFarmerAmount,
  unaccountedFarmersPool: sheet.unaccountedFarmersPool,
  nyirayoOperationalMargin: sheet.nyirayoOperationalMargin,
  nyirayoTotalAfterOperations: sheet.nyirayoTotalAfterOperations,
  farmerTransportTotal: sheet.farmerTransportTotal,
  farmerDeductionsTotal: sheet.farmerDeductionsTotal,
  farmerPayableTotal: sheet.farmerPayableTotal,
  accountRoutedPayable: sheet.accountRoutedPayable,
  ownerListRoutedPayable: sheet.ownerListRoutedPayable,
  nyirayoRecordedMilkValue: sheet.nyirayoRecordedMilkValue,
  farmersComparisonMilkValue: sheet.farmersComparisonMilkValue,
  nyirayoMilkDifference: sheet.nyirayoMilkDifference,
  nyirayoTransportAmount: sheet.nyirayoTransportAmount,
  nyirayoDeductionsAmount: sheet.nyirayoDeductionsAmount,
  nyirayoOwnAccountingBalance: sheet.nyirayoOwnAccountingBalance,
  ownerNameListFarmerSettlementAmount: sheet.ownerNameListFarmerSettlementAmount,
  nyirayoTotalWithOwnerList: sheet.nyirayoTotalWithOwnerList,
});

const groupEligibleFarmersByCollector = (farmerTotals = []) => {
  const grouped = new Map();
  for (const farmer of farmerTotals || []) {
    const collectorUserId = Number(farmer?.collectorUserId);
    if (!Number.isSafeInteger(collectorUserId) || collectorUserId <= 0) continue;
    if (Number(farmer.totalVolume || 0) <= 0) continue;
    if (!grouped.has(collectorUserId)) grouped.set(collectorUserId, []);
    grouped.get(collectorUserId).push(farmer);
  }
  return grouped;
};

const formatDairyCollectorSettlementRows = (collectorTotals = [], centerPrice = 400, farmerTotals = null) => {
  const eligibleFarmersByCollector = farmerTotals ? groupEligibleFarmersByCollector(farmerTotals) : null;
  const rows = (collectorTotals || []).map((row, index) => {
    const isUnpriced = row.milkValueComplete === false || row.grossAmount === null || row.gross_amount === null;
    const validVolume = Number(row.total_volume ?? row.validVolumeLiters ?? row.totalVolume ?? 0);
    const explicitPrice = Number(row.price_per_liter ?? row.pricePerLiter ?? 0);
    const gross = isUnpriced
      ? null
      : Number(row.gross_amount ?? row.grossAmount ?? (validVolume * (explicitPrice || centerPrice || 400)));
    const price = explicitPrice > 0
      ? explicitPrice
      : gross !== null && validVolume > 0
        ? roundAmount(gross / validVolume)
        : gross !== null ? Number(centerPrice || 0) || null : null;
    const adjustments = Number(row.adjustments ?? row.loss_adjustments ?? row.lossAdjustments ?? row.totalDeductions ?? 0);
    const net = isUnpriced
      ? null
      : Number(row.net_amount ?? row.netAmount ?? (gross - adjustments));

    const collectorCode = `#${String(index + 1).padStart(3, '0')}`;
    const collectorName = String(row.collector_name ?? row.collectorName ?? row.name ?? 'Umucunda');
    const phone = String(row.phone ?? '—');
    const nationalId = String(row.national_id ?? row.nationalId ?? '—');
    const accountNumber = String(row.account_number ?? row.accountNumber ?? 'Kuri Konti / Cash');
    const collectorUserId = Number(row.collector_user_id ?? row.collectorUserId);
    const eligibleFarmers = Array.isArray(row.farmers)
      ? row.farmers
      : Array.isArray(row.eligibleFarmers)
        ? row.eligibleFarmers
        : eligibleFarmersByCollector?.get(collectorUserId) || [];
    const assignedFarmerCount = eligibleFarmers.length
      ? eligibleFarmers.length
      : Number(row.assignedFarmerCount || 0);
    const ejohezaDeductions = roundAmount(eligibleFarmers.reduce((sum, farmer) => (
      sum + Number(farmer.ejohezaDeductions || 0)
    ), 0));
    const otherDeductions = roundAmount(eligibleFarmers.reduce((sum, farmer) => {
      const other = farmer.otherDeductions ?? Math.max(
        0,
        Number(farmer.totalDeductions || 0) - Number(farmer.ejohezaDeductions || 0)
      );
      return sum + Number(other || 0);
    }, 0));

    return {
      ...row,
      collectorUserId,
      collectorCode,
      code: row.code || collectorCode,
      collectorName,
      name: row.name || collectorName,
      role: 'collector',
      phone,
      nationalId,
      accountNumber,
      assignedFarmerCount,
      eligibleFarmerCount: assignedFarmerCount,
      farmers: eligibleFarmers,
      validVolumeLiters: validVolume,
      totalVolume: validVolume,
      volumeLiters: validVolume,
      pricePerLiter: price,
      grossAmount: gross,
      totalTransport: 0,
      adjustments,
      lossAdjustments: adjustments,
      totalDeductions: gross === null ? null : adjustments,
      ejohezaDeductions,
      otherDeductions,
      netAmount: net,
      isReconciled: gross === null ? null : true,
    };
  });
  return eligibleFarmersByCollector
    ? rows.filter((row) => row.farmers.length > 0)
    : rows;
};

function buildDairyCollectorSettlementRows(firstArg = [], secondArg = 400) {
  if (firstArg && typeof firstArg === 'object' && !Array.isArray(firstArg) && firstArg.repository) {
    return (async () => {
      const { dairyUserId, rangeStart, rangeEnd, centerFilter = null, repository, centerPrice = 400, farmerTotals = null } = firstArg;
      const collectorTotals = await repository.getDairyCollectorTotals({ ownerUserId: dairyUserId, rangeStart, rangeEnd, centerFilter });
      return formatDairyCollectorSettlementRows(collectorTotals, centerPrice, farmerTotals);
    })();
  }
  const totals = Array.isArray(firstArg) ? firstArg : (firstArg?.collectorTotals || []);
  const centerPrice = typeof secondArg === 'number' ? secondArg : (firstArg?.centerPrice ?? 400);
  const farmerTotals = Array.isArray(firstArg) ? null : (firstArg?.farmerTotals ?? null);
  return formatDairyCollectorSettlementRows(totals, centerPrice, farmerTotals);
}

const getSummary = async ({ ownerUserId, actorId = ownerUserId, query: rawQuery = {}, repository = defaultRepository, settlementRepository = null, now = new Date() }) => {
  const ownerId = Number(ownerUserId);
  const actorUserId = Number(actorId);
  if (!Number.isSafeInteger(ownerId) || ownerId <= 0 || !Number.isSafeInteger(actorUserId) || actorUserId <= 0) {
    throw badRequest('A valid account is required to generate the Ukwezi report.');
  }
  if (actorUserId !== ownerId) {
    throw Object.assign(new Error('You do not have access to this Ukwezi account.'), { statusCode: 403, code: 'REPORT_ACCESS_DENIED' });
  }
  const filters = normalizeFilters(rawQuery);
  if ((filters.startDate && !filters.endDate) || (!filters.startDate && filters.endDate)) throw badRequest('Both startDate and endDate are required for a custom range.');
  if (filters.startDate && !isIsoDate(filters.startDate)) throw badRequest('Invalid startDate. Expected YYYY-MM-DD.');
  if (filters.endDate && !isIsoDate(filters.endDate)) throw badRequest('Invalid endDate. Expected YYYY-MM-DD.');
  if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) throw badRequest('startDate must be on or before endDate.');
  const [rangeStart, rangeEnd] = getPeriodRange({ ...filters, now });
  const centerFilter = filters.collectionCenter ? filters.collectionCenter.toLowerCase() : null;
  const profile = await repository.getUserProfile(ownerId);
  const isCollector = profile?.accountType === 'COLLECTOR';
  const isDairy = profile?.accountType === 'COLLECTION_CENTER';
  if (!isCollector && !isDairy) {
    throw Object.assign(new Error('Ukwezi reports are available to Collector and Collection Center accounts only.'), { statusCode: 403, code: 'REPORT_ACCOUNT_TYPE_FORBIDDEN' });
  }
  if (isDairy && filters.farmerId) throw badRequest('Farmer filters are not available for Collection Center accounting.');
  const farmerOwnerId = isCollector && repository.getCollectorDairyOwnerId
    ? (await repository.getCollectorDairyOwnerId(ownerId)) || ownerId
    : ownerId;
  const farmerCollectorUserId = isCollector && farmerOwnerId !== ownerId ? ownerId : null;
  let ejohezaAccountingHistory = [];
  let ejohezaHistoryAvailable = true;
  if (settlementRepository?.getPeriodAccountingHistory) {
    try {
      ejohezaAccountingHistory = await settlementRepository.getPeriodAccountingHistory({
        ownerUserId: farmerOwnerId,
        collectorUserId: farmerCollectorUserId,
        rangeStart,
        rangeEnd,
      });
    } catch (error) {
      if (!isMissingSettlementSchema(error)) throw error;
      ejohezaHistoryAvailable = false;
      ejohezaAccountingHistory = [{
        history_type: 'unavailable',
        period_start: rangeStart,
        period_end: rangeEnd,
        collector_user_id: farmerCollectorUserId,
        farmer_id: null,
        details: {},
      }];
    }
  }
  const [totalFarmers, periodTotals, todayTotals, loadedDeductions] = await Promise.all([
    repository.getTotalFarmers({ ownerUserId: farmerOwnerId, centerFilter, collectorUserId: farmerCollectorUserId }),
    repository.getPeriodTotals({ ownerUserId: farmerOwnerId, rangeStart, rangeEnd, centerFilter, farmerId: filters.farmerId, collectorUserId: farmerCollectorUserId }),
    repository.getTodayTotals({ ownerUserId: farmerOwnerId, date: formatDate(now), centerFilter, collectorUserId: farmerCollectorUserId }),
    isDairy ? Promise.resolve(0) : repository.getTotalDeductions({ ownerUserId: farmerOwnerId, rangeStart, rangeEnd, centerFilter, farmerId: filters.farmerId, collectorUserId: farmerCollectorUserId }),
  ]);
  let totalDeductions = Number(loadedDeductions || 0);
  const centerPrice = repository.getCurrentCenterPrice
    ? await repository.getCurrentCenterPrice({ ownerUserId: farmerOwnerId, centerName: filters.collectionCenter, date: formatDate(now) })
    : null;
  const configuredCenterPrice = Number(centerPrice?.pricePerLiter ?? centerPrice?.price_per_liter ?? 0);
  const pricePerLiter = configuredCenterPrice > 0 ? configuredCenterPrice : 400;
  const loadedFarmerTotals = await repository.getFarmerTotals({
    ownerUserId: farmerOwnerId,
    rangeStart,
    rangeEnd,
    centerFilter,
    farmerId: filters.farmerId,
    collectorUserId: farmerCollectorUserId,
    defaultPricePerLiter: pricePerLiter,
    ejohezaAccountingHistory,
  });
  const farmerTotals = sortAccountingRows(loadedFarmerTotals
    .filter((farmer) => Number(farmer.totalVolume || 0) > 0)
    .map((farmer) => {
      const ejohezaWasReturned = Object.prototype.hasOwnProperty.call(farmer, 'ejohezaDeductions');
      const ejohezaCalculationStatus = farmer.ejohezaCalculationStatus
        || (!ejohezaWasReturned && Number(farmer.totalVolume || 0) > 0 ? 'HISTORICAL_REVIEW_REQUIRED' : 'CALCULATED');
      const ejohezaReviewLiters = Number(farmer.ejohezaReviewLiters
        ?? (ejohezaCalculationStatus === 'HISTORICAL_REVIEW_REQUIRED' ? farmer.totalVolume : 0));
      const base = {
        ...farmer,
        milkValueComplete: farmer.milkValueComplete !== false,
        transportIsComplete: farmer.transportIsComplete !== false,
        ejohezaDeductions: ejohezaWasReturned ? farmer.ejohezaDeductions : null,
        ejohezaCalculationStatus,
        historicalEjohezaReviewAmount: Number(farmer.historicalEjohezaReviewAmount
          ?? (ejohezaReviewLiters * 50).toFixed(2)),
        totalDeductions: Number(farmer.totalDeductions || 0),
        ifishiTotalDeductions: roundAmount(Number(farmer.totalDeductions || 0)),
        ifishiNetAmount: farmer.transportIsComplete === false || farmer.milkValueComplete === false ? null : roundAmount(Number(farmer.grossAmount || 0) - Number(farmer.totalTransport || 0) - Number(farmer.totalDeductions || 0)),
        netAmount: farmer.transportIsComplete === false || farmer.milkValueComplete === false ? null : roundAmount(Number(farmer.grossAmount || 0) - Number(farmer.totalTransport || 0) - Number(farmer.totalDeductions || 0)),
      };
      if (isDairy) {
        return {
          ...base,
          transportIsComplete: true,
          totalTransport: 0,
          netAmount: farmer.milkValueComplete === false ? null : roundAmount(Number(farmer.grossAmount || 0) - Number(farmer.totalDeductions || 0)),
          ifishiNetAmount: farmer.milkValueComplete === false ? null : roundAmount(Number(farmer.grossAmount || 0) - Number(farmer.totalDeductions || 0)),
        };
      }
      return base;
    }), filters.sortBy, filters.sortDirection);
  const milkLossRecords = repository.getMilkLossRecords
    ? await repository.getMilkLossRecords({ ownerUserId: farmerOwnerId, rangeStart, rangeEnd, centerFilter, farmerId: filters.farmerId, collectorUserId: farmerCollectorUserId })
    : [];
  const transportIsComplete = !isCollector || farmerTotals.every((farmer) => farmer.transportIsComplete !== false);
  const totalTransport = isCollector
    ? transportIsComplete ? roundAmount(farmerTotals.reduce((sum, farmer) => sum + Number(farmer.totalTransport || 0), 0)) : null
    : 0;
  const totalVolume = Number(periodTotals?.totalVolume || 0);
  const farmerMilkValueIsComplete = farmerTotals.every((farmer) => farmer.milkValueComplete !== false);
  const grossAmount = farmerMilkValueIsComplete
    ? roundAmount(farmerTotals.reduce((sum, farmer) => sum + Number(farmer.grossAmount || 0), 0))
    : (totalVolume > 0 && pricePerLiter > 0 ? roundAmount(totalVolume * pricePerLiter) : null);
  let netAmount = isCollector
    ? transportIsComplete ? roundAmount(farmerTotals.reduce((sum, farmer) => sum + Number(farmer.netAmount || 0), 0)) : null
    : grossAmount === null ? null : roundAmount(grossAmount - Number(totalDeductions || 0));
  const isUkweziHalfMonth = ['first-half', 'firsthalf', 'fifteen', 'second-half', 'secondhalf'].includes(filters.periodType);
  const settlementAllowed = !filters.farmerId && (!centerFilter || isUkweziHalfMonth);
  let ownSheet = null;
  let collectorSettlementRows = [];
  if (settlementAllowed && isCollector) {
    ownSheet = await calculateCollectorBalanceSheet({
      collectorUserId: ownerId,
      farmerOwnerUserId: farmerOwnerId,
      farmerCollectorUserId,
      centerFilter,
      rangeStart,
      rangeEnd,
      farmerTotals,
      defaultPricePerLiter: configuredCenterPrice,
      ejohezaAccountingHistory,
      repository,
    });
    collectorSettlementRows = [projectSettlementRow({ sheet: ownSheet, profile })];
  }
  if (settlementAllowed && isDairy && typeof repository.getDairyCollectorTotals === 'function') {
    collectorSettlementRows = await buildDairyCollectorSettlementRows({
      dairyUserId: ownerId,
      rangeStart,
      rangeEnd,
      centerFilter,
      repository,
      farmerTotals,
    });
  }
  const dairyFarmerDeductions = isDairy
    ? roundAmount(farmerTotals.reduce((sum, farmer) => sum + Number(farmer.totalDeductions || 0), 0))
    : 0;
  const totalFarmerEjoheza = roundAmount(farmerTotals.reduce((sum, farmer) => sum + Number(farmer.ejohezaDeductions || 0), 0));
  const dairyFarmerOtherDeductions = isDairy
    ? roundAmount(farmerTotals.reduce((sum, farmer) => {
      const other = farmer.otherDeductions ?? Math.max(
        0,
        Number(farmer.totalDeductions || 0) - Number(farmer.ejohezaDeductions || 0)
      );
      return sum + Number(other || 0);
    }, 0))
    : 0;
  if (isCollector && ownSheet) totalDeductions = roundAmount(Number(ownSheet.collectorFarmerDeductions || 0)
    + Number(ownSheet.collectorEjohezaAmount || 0));
  if (isDairy) {
    totalDeductions = dairyFarmerDeductions;
    netAmount = grossAmount === null ? null : roundAmount(grossAmount - dairyFarmerDeductions);
  }
  const collectorSettlementRow = collectorSettlementRows[0] || null;
  const paymentView = isCollector ? ownSheet : null;
  const collectorEntries = ownSheet?.entries || [];
  // totalVolume declared above
  const totalAmount = Number(periodTotals.totalAmount || 0);
  const ownerIfishiEntries = isCollector && repository.getOwnerIfishiHistory
    ? await repository.getOwnerIfishiHistory({ ownerUserId: ownerId, startDate: rangeStart, endDate: rangeEnd })
    : [];
  const parsedOwnerIfishiEntries = ownerIfishiEntries.map((entry) => {
    const validVolume = Number(entry.validVolumeLiters ?? entry.volumeLiters ?? entry.volume_liters ?? 0);
    const recordedPrice = Number(entry.pricePerLiter ?? entry.price_per_liter ?? 0);
    const grossAmountValue = entry.grossAmount === null || entry.grossAmount === undefined
      ? validVolume > 0 && recordedPrice > 0 ? roundAmount(validVolume * recordedPrice) : null
      : Number(entry.grossAmount || 0);
    return { validVolume, grossAmountValue, recordedPrice };
  });
  const ownerIfishiVolume = parsedOwnerIfishiEntries.reduce((sum, entry) => sum + entry.validVolume, 0);
  const ownerIfishiGross = parsedOwnerIfishiEntries.some((entry) => entry.validVolume > 0 && entry.grossAmountValue === null)
    ? null
    : roundAmount(parsedOwnerIfishiEntries.reduce((sum, entry) => sum + Number(entry.grossAmountValue || 0), 0));
  const ownerGeneratedGross = isCollector ? (parsedOwnerIfishiEntries.length ? ownerIfishiGross : ownSheet?.collectorGross ?? null) : grossAmount;
  const ownerGeneratedVolume = isCollector ? (parsedOwnerIfishiEntries.length ? ownerIfishiVolume : Number(ownSheet?.collectorEffectiveLiters ?? totalVolume)) : totalVolume;
  const ownerRowNetAmount = isCollector && ownSheet
    ? (ownerGeneratedGross === null || ownSheet.collectorFarmerMilkValue === null || ownSheet.collectorTransportIsComplete === false
      ? null
      : roundAmount(ownerGeneratedGross - Number(ownSheet.collectorFarmerMilkValue || 0) + Number(ownSheet.collectorFarmerTransport || 0) + Number(ownSheet.collectorFarmerOtherDeductions || 0) - Number(ownSheet.collectorEjohezaAmount || 0)))
    : isDairy
      ? (ownerGeneratedGross === null ? null : roundAmount(ownerGeneratedGross - Number(totalDeductions || 0)))
      : null;
  const ownerSettlementRow = isCollector ? {
    isOwner: true,
    farmerId: null,
    name: profile.name,
    farmerName: profile.name,
    nationalId: profile.nationalId || profile.national_id || null,
    phone: profile.phone || null,
    accountNumber: profile.accountNumber || profile.account_number || null,
    totalVolume: ownerGeneratedVolume,
    pricePerLiter: parsedOwnerIfishiEntries.length ? (ownerIfishiGross === null ? null : roundAmount(ownerIfishiGross / Math.max(ownerIfishiVolume, 1))) : (ownSheet?.collectorPricePerLiter ?? null),
    grossAmount: ownerGeneratedGross,
    totalTransport: ownSheet ? (ownSheet.collectorTransportIsComplete === false ? null : 0) : 0,
    totalDeductions: ownSheet?.collectorFarmerMilkValue ?? null,
    otherDeductions: ownSheet?.collectorFarmerOtherDeductions ?? null,
    ejohezaDeductions: ownSheet?.collectorEjohezaAmount ?? null,
    farmerPayable: ownSheet?.collectorFarmerPayable ?? null,
    netAmount: ownerRowNetAmount,
    nyirayoMilkValue: ownSheet?.nyirayoMilkValue ?? null,
    farmersMilkValue: ownSheet?.farmersMilkValue ?? null,
    nyirayoBaseDifference: ownSheet?.nyirayoBaseDifference ?? null,
    transportAmount: ownSheet?.transportAmount ?? null,
    farmerDeductions: ownSheet?.farmerOtherDeductions ?? null,
    retainedNoAccountFarmerAmount: ownSheet?.retainedNoAccountFarmerAmount ?? null,
    unaccountedFarmersPool: ownSheet?.unaccountedFarmersPool ?? null,
    nyirayoOperationalMargin: ownSheet?.nyirayoOperationalMargin ?? null,
    nyirayoTotalAfterOperations: ownSheet?.nyirayoTotalAfterOperations ?? null,
    farmerTransportTotal: ownSheet?.farmerTransportTotal ?? null,
    farmerDeductionsTotal: ownSheet?.farmerDeductionsTotal ?? null,
    farmerPayableTotal: ownSheet?.farmerPayableTotal ?? null,
    accountRoutedPayable: ownSheet?.accountRoutedPayable ?? null,
    ownerListRoutedPayable: ownSheet?.ownerListRoutedPayable ?? null,
    nyirayoRecordedMilkValue: ownSheet?.nyirayoRecordedMilkValue ?? null,
    farmersComparisonMilkValue: ownSheet?.farmersComparisonMilkValue ?? null,
    nyirayoMilkDifference: ownSheet?.nyirayoMilkDifference ?? null,
    nyirayoTransportAmount: ownSheet?.nyirayoTransportAmount ?? null,
    nyirayoDeductionsAmount: ownSheet?.nyirayoDeductionsAmount ?? null,
    nyirayoOwnAccountingBalance: ownSheet?.nyirayoOwnAccountingBalance ?? null,
    ownerNameListFarmerSettlementAmount: ownSheet?.ownerNameListFarmerSettlementAmount ?? null,
    nyirayoTotalWithOwnerList: ownSheet?.nyirayoTotalWithOwnerList ?? null,
  } : isDairy ? {
    isOwner: true,
    farmerId: null,
    name: profile.name,
    farmerName: profile.name,
    nationalId: profile.nationalId || profile.national_id || null,
    phone: profile.phone || null,
    accountNumber: profile.accountNumber || profile.account_number || null,
    totalVolume,
    pricePerLiter: grossAmount === null || totalVolume <= 0 ? null : Number((grossAmount / totalVolume).toFixed(2)),
    grossAmount,
    totalTransport: 0,
    otherDeductions: 0,
    totalDeductions: Number(totalDeductions || 0),
    netAmount,
  } : null;
  let settlementAccounting = null;
  let settlementAccountingStatus = null;
  let reportFarmerTotals = farmerTotals;
  if (settlementRepository?.getPeriodFinancials && settlementAllowed && isUkweziHalfMonth && (isCollector || isDairy)) {
    try {
      settlementAccountingStatus = 'AVAILABLE';
    const settlementData = await settlementRepository.getPeriodFinancials({
      ownerUserId: farmerOwnerId,
      collectorUserId: farmerCollectorUserId,
      rangeStart,
      rangeEnd,
    });
    const settlementByFarmer = new Map();
    const getFarmerSettlement = (farmerId) => {
      const id = Number(farmerId);
      if (!settlementByFarmer.has(id)) settlementByFarmer.set(id, {
        saccoEligible: false,
        saccoEligiblePayable: 0,
        saccoDistributionInstruction: 0,
        saccoConfirmedAmount: 0,
        retainedUnpaidAmount: 0,
        cashApprovedAmount: 0,
        cashConfirmedAmount: 0,
        debtRepaymentAmount: 0,
        openingDebt: 0,
        outstandingDebt: 0,
        debtBalanceComplete: true,
        legacyUnallocatedDebtRepayments: 0,
      });
      return settlementByFarmer.get(id);
    };
    for (const settlement of settlementData.settlements || []) {
      const entry = getFarmerSettlement(settlement.farmer_id);
      const amount = Number(settlement.amount || 0);
      const confirmed = settlement.status === 'CONFIRMED';
      if (settlement.payment_type === 'CASH') {
        if (settlement.status === 'APPROVED' || confirmed) entry.cashApprovedAmount += amount;
        if (confirmed) entry.cashConfirmedAmount += Number(settlement.settled_amount || amount);
      } else if (settlement.payment_type === 'SACCO' && confirmed) {
        entry.saccoConfirmedAmount += Number(settlement.settled_amount || amount);
      }
    }
    for (const repayment of settlementData.repayments || []) {
      getFarmerSettlement(repayment.farmer_id).debtRepaymentAmount += Number(repayment.amount || 0);
    }
    for (const debt of settlementData.debts || []) {
      const entry = getFarmerSettlement(debt.farmer_id);
      const unallocated = Number(debt.legacy_unallocated_repayments || 0);
      entry.legacyUnallocatedDebtRepayments += unallocated;
      if (unallocated > 0) entry.debtBalanceComplete = false;
      else {
        const openingBalance = Number(debt.opening_balance || 0);
        entry.outstandingDebt += Math.max(0, openingBalance - Number(debt.repaid_through_end || 0));
        if (String(debt.period_start || '') < rangeStart) {
          entry.openingDebt += Math.max(0, openingBalance - Number(debt.repaid_before_start || 0));
        }
      }
    }
    let expectedFarmerPayable = 0;
    let saccoEligiblePayable = 0;
    let saccoDistributionInstruction = 0;
    let saccoConfirmedAmount = 0;
    let retainedUnpaidAmount = 0;
    let cashApprovedAmount = 0;
    let cashConfirmedAmount = 0;
    let debtRepaymentAmount = 0;
    let openingDebt = 0;
    let outstandingDebt = 0;
    let legacyUnallocatedDebtRepayments = 0;
    let debtBalancesComplete = true;
    let unexplainedDiscrepancy = 0;
    let farmerPayablesComplete = true;
    reportFarmerTotals = farmerTotals.map((farmer) => {
      const details = getFarmerSettlement(farmer.farmerId);
      const payable = farmer.netAmount == null ? null : Number(farmer.netAmount);
      const availableAfterDebtRecovery = payable === null ? null : Math.max(0, payable - details.debtRepaymentAmount);
      details.saccoEligible = hasValidSaccoAccount(farmer)
        && (payable === null || isUkweziPaymentEligible(payable));
      details.saccoEligiblePayable = payable === null ? null : details.saccoEligible ? Math.max(0, payable) : 0;
      details.availableAfterDebtRecovery = availableAfterDebtRecovery;
      details.saccoDistributionInstruction = availableAfterDebtRecovery === null ? null : details.saccoEligible ? Math.max(0, availableAfterDebtRecovery - details.cashConfirmedAmount - details.saccoConfirmedAmount) : 0;
      details.retainedUnpaidAmount = availableAfterDebtRecovery === null ? null : !details.saccoEligible ? Math.max(0, availableAfterDebtRecovery - details.cashConfirmedAmount) : 0;
      const saccoUnpaidAmount = details.saccoEligible && availableAfterDebtRecovery !== null ? Math.max(0, availableAfterDebtRecovery - details.saccoConfirmedAmount) : 0;
      const paidOverage = details.cashConfirmedAmount + details.saccoConfirmedAmount + details.debtRepaymentAmount - Math.max(0, Number(payable || 0));
      details.unexplainedDiscrepancy = payable === null ? null : roundAmount(paidOverage > 0 ? -paidOverage : 0);
      if (payable !== null) {
        expectedFarmerPayable += Math.max(0, Number(payable || 0));
        unexplainedDiscrepancy += Number(details.unexplainedDiscrepancy || 0);
        saccoEligiblePayable += details.saccoEligiblePayable || 0;
        saccoDistributionInstruction += details.saccoDistributionInstruction || 0;
        retainedUnpaidAmount += details.retainedUnpaidAmount || 0;
      } else farmerPayablesComplete = false;
      saccoConfirmedAmount += details.saccoConfirmedAmount;
      cashApprovedAmount += details.cashApprovedAmount;
      cashConfirmedAmount += details.cashConfirmedAmount;
      debtRepaymentAmount += details.debtRepaymentAmount;
      if (details.debtBalanceComplete) openingDebt += details.openingDebt;
      if (details.debtBalanceComplete) outstandingDebt += details.outstandingDebt;
      else debtBalancesComplete = false;
      legacyUnallocatedDebtRepayments += details.legacyUnallocatedDebtRepayments;
      return { ...farmer, settlement: {
        ...details,
        openingDebt: details.debtBalanceComplete ? roundAmount(details.openingDebt) : null,
        closingDebt: details.debtBalanceComplete ? roundAmount(details.outstandingDebt) : null,
        outstandingDebt: details.debtBalanceComplete ? roundAmount(details.outstandingDebt) : null,
      } };
    });
    const settlementBreakdown = reportFarmerTotals.reduce((sum, farmer) => {
      if (farmer.netAmount == null) return sum;
      const details = farmer.settlement;
      const effectivePayable = Math.max(0, Number(farmer.netAmount));
      const saccoUnpaid = details.saccoEligible ? Math.max(0, effectivePayable - details.debtRepaymentAmount - details.cashConfirmedAmount - details.saccoConfirmedAmount) : 0;
      return sum + effectivePayable - details.debtRepaymentAmount - details.cashConfirmedAmount - details.saccoConfirmedAmount
        - details.retainedUnpaidAmount - saccoUnpaid - Number(details.unexplainedDiscrepancy || 0);
    }, 0);
    const farmerNetBalancesComplete = reportFarmerTotals.every((farmer) => farmer.netAmount !== null && farmer.netAmount !== undefined);
    const signedFarmerNetBalance = farmerNetBalancesComplete
      ? roundAmount(reportFarmerTotals.reduce((sum, farmer) => sum + Number(farmer.netAmount || 0), 0))
      : null;
    const negativeFarmerNetBalance = farmerNetBalancesComplete
      ? roundAmount(reportFarmerTotals.reduce((sum, farmer) => sum + Math.max(0, -Number(farmer.netAmount || 0)), 0))
      : null;
    const negativeFarmerCount = farmerNetBalancesComplete
      ? reportFarmerTotals.filter((farmer) => Number(farmer.netAmount) < 0).length
      : null;
    const farmerGross = farmerMilkValueIsComplete ? grossAmount : null;
    const ownerGrossValue = isCollector ? ownerGeneratedGross ?? null : grossAmount;
    const ownerGrossDiscrepancy = isCollector
      ? ownerGrossValue === null || ownSheet?.collectorFarmerMilkValue === null || ownSheet?.collectorSurplusAmount === null
        ? null
        : roundAmount(ownerGrossValue - ownSheet.collectorFarmerMilkValue - ownSheet.collectorSurplusAmount)
      : ownerGrossValue === null || farmerGross === null ? null : roundAmount(ownerGrossValue - farmerGross);
    const calculatedBaseDiff = isCollector
      ? (ownSheet?.nyirayoBaseDifference ?? null)
      : (ownerGrossValue === null || farmerGross === null ? null : roundAmount(ownerGrossValue - farmerGross));
    const calculatedTransport = isCollector ? (ownSheet?.transportAmount ?? null) : 0;
    const calculatedDeductions = isCollector ? (ownSheet?.farmerOtherDeductions ?? null) : isDairy ? dairyFarmerOtherDeductions : Number(totalDeductions || 0);
    const calculatedNoAccount = isCollector
      ? (ownSheet?.retainedNoAccountFarmerAmount ?? null)
      : (farmerPayablesComplete ? roundAmount(retainedUnpaidAmount) : null);
    const calculatedOperationalMargin = isCollector
      ? (ownSheet?.nyirayoOperationalMargin ?? null)
      : (calculatedBaseDiff === null ? null : roundAmount(calculatedBaseDiff + (calculatedTransport || 0) + (calculatedDeductions || 0)));
    const calculatedTotalWithOwnerList = isCollector
      ? (ownSheet?.nyirayoTotalAfterOperations ?? null)
      : ((calculatedOperationalMargin === null || calculatedNoAccount === null) ? null : roundAmount(calculatedOperationalMargin + calculatedNoAccount));
    settlementAccounting = {
      rangeStart,
      rangeEnd,
      farmerGross,
      signedFarmerNetBalance,
      negativeFarmerNetBalance,
      negativeFarmerCount,
      expectedFarmerPayable: farmerPayablesComplete ? roundAmount(expectedFarmerPayable) : null,
      farmersMilkValue: farmerGross,
      farmerTransportTotal: totalTransport,
      farmerDeductionsTotal: Number(totalDeductions || 0),
      farmerPayableTotal: farmerPayablesComplete ? roundAmount(expectedFarmerPayable) : null,
      accountRoutedPayable: farmerPayablesComplete ? roundAmount(saccoEligiblePayable) : null,
      ownerListRoutedPayable: farmerPayablesComplete ? roundAmount(retainedUnpaidAmount) : null,
      saccoEligiblePayable: farmerPayablesComplete ? roundAmount(saccoEligiblePayable) : null,
      saccoDistributionInstruction: farmerPayablesComplete ? roundAmount(saccoDistributionInstruction) : null,
      saccoConfirmedAmount: roundAmount(saccoConfirmedAmount),
      retainedUnpaidAmount: farmerPayablesComplete ? roundAmount(retainedUnpaidAmount) : null,
      cashApprovedAmount: roundAmount(cashApprovedAmount),
      cashConfirmedAmount: roundAmount(cashConfirmedAmount),
      debtRepaymentAmount: roundAmount(debtRepaymentAmount),
      openingDebt: debtBalancesComplete ? roundAmount(openingDebt) : null,
      outstandingDebt: debtBalancesComplete ? roundAmount(outstandingDebt) : null,
      legacyUnallocatedDebtRepayments: roundAmount(legacyUnallocatedDebtRepayments),
      debtBalancesComplete,
      unexplainedDiscrepancy: farmerPayablesComplete ? roundAmount(unexplainedDiscrepancy + settlementBreakdown) : null,
      ownerGrossReconciliation: {
        ownerGross: ownerGrossValue,
        farmerGross: isCollector ? ownSheet?.collectorFarmerMilkValue ?? null : farmerGross,
        surplus: isCollector ? ownSheet?.collectorSurplusAmount ?? null : 0,
        discrepancy: ownerGrossDiscrepancy,
        baseDifference: calculatedBaseDiff,
        transportAmount: calculatedTransport,
        farmerDeductions: calculatedDeductions,
        farmerEjoheza: isCollector ? (ownSheet?.collectorFarmerEjoheza ?? null) : isDairy ? totalFarmerEjoheza : 0,
        farmerOtherDeductions: calculatedDeductions,
        ownerEjoheza: isCollector ? (ownSheet?.collectorEjohezaAmount ?? null) : null,
        retainedNoAccountFarmerAmount: calculatedNoAccount,
        operationalMargin: calculatedOperationalMargin,
        totalAfterOperations: calculatedTotalWithOwnerList,
        nyirayoRecordedMilkValue: ownerGrossValue,
        farmersComparisonMilkValue: isCollector ? ownSheet?.collectorFarmerMilkValue ?? null : farmerGross,
        nyirayoMilkDifference: calculatedBaseDiff,
        nyirayoTransportAmount: isCollector ? (ownSheet?.transportAmount ?? null) : 0,
        nyirayoDeductionsAmount: calculatedDeductions,
        nyirayoOwnAccountingBalance: calculatedOperationalMargin,
        ownerNameListFarmerSettlementAmount: calculatedNoAccount,
        nyirayoTotalWithOwnerList: calculatedTotalWithOwnerList,
      },
      farmers: reportFarmerTotals,
    };
    } catch (error) {
      if (!isMissingSettlementSchema(error)) throw error;
      settlementAccountingStatus = 'MIGRATION_REQUIRED';
    }
  }
  const totalCollectorEjoheza = roundAmount(Number(ownSheet?.collectorEjohezaAmount || 0));
  const historicalEjohezaReviewAmount = roundAmount(
    farmerTotals.reduce((sum, farmer) => sum + Number(farmer.historicalEjohezaReviewAmount || 0), 0)
    + Number(ownSheet?.historicalEjohezaReviewAmount || 0)
  );
  const totalEjoheza = roundAmount(totalFarmerEjoheza + totalCollectorEjoheza);
  return {
    periodType: filters.periodType,
    rangeStart,
    rangeEnd,
    collectionCenter: filters.collectionCenter || null,
    pricePerLiter: pricePerLiter > 0 ? pricePerLiter : 400,
    totalFarmers: Number(totalFarmers || 0),
    totalVolume,
    totalAmount,
    totalMorning: Number(periodTotals.totalMorning || 0),
    totalEvening: Number(periodTotals.totalEvening || 0),
    totalDeductions: Number(totalDeductions || 0),
    totalFarmerEjoheza,
    totalCollectorEjoheza,
    totalEjoheza,
    ejohezaRateRwfPerLiter: 50,
    historicalEjohezaReviewAmount,
    ejohezaHistoryAvailable,
    totalAdvance: 0,
    totalUmwenda: 0,
    totalDebt: 0,
    totalOther: isDairy
      ? dairyFarmerOtherDeductions
      : isCollector && ownSheet
        ? ownSheet.collectorFarmerOtherDeductions
        : Number(farmerTotals.reduce((sum, farmer) => sum + Number(farmer.otherDeductions || 0), 0).toFixed(2)),
    totalTransport,
    netAmount,
    totalMilkMonth: totalVolume,
    totalRevenueMonth: isCollector && ownSheet ? (ownSheet.collectorGross ?? (grossAmount ?? (totalVolume > 0 ? roundAmount(totalVolume * pricePerLiter) : 0))) : (grossAmount ?? (totalVolume > 0 ? roundAmount(totalVolume * pricePerLiter) : 0)),
    ownerGeneratedGross,
    ownerGeneratedVolume,
    totalTransportFeesMonth: isCollector ? totalTransport : 0,
    totalDeductionsMonth: Number(totalDeductions || 0),
    netRevenueMonth: isCollector && ownSheet
      ? ownSheet.collectorPayable
      : isDairy
        ? grossAmount === null ? null : roundAmount(grossAmount - dairyFarmerDeductions)
        : netAmount,
    todayMorning: Number(todayTotals.todayMorning || 0),
    todayEvening: Number(todayTotals.todayEvening || 0),
    todayTotal: Number(todayTotals.todayTotal || 0),
    todayAmount: Number(todayTotals.todayAmount || 0),
    expectedAmount: Number(todayTotals.todayAmount || 0),
    farmerPayments: reportFarmerTotals,
    monthlyFarmerTotals: reportFarmerTotals,
    settlementAccounting,
    milkLossRecords,
    collectorActualVolume: ownSheet?.collectorEffectiveLiters ?? 0,
    collectorEffectiveVolume: ownSheet?.collectorEffectiveLiters ?? 0,
    collectorEffectiveLiters: ownSheet?.collectorEffectiveLiters ?? 0,
    collectorOriginalVolume: ownSheet?.collectorOriginalLiters ?? 0,
    collectorLostVolume: ownSheet?.collectorLostLiters ?? 0,
    collectorGross: ownSheet?.collectorGross ?? null,
    collectorFarmerMilkValue: ownSheet?.collectorFarmerMilkValue ?? null,
    collectorTotalFarmersPayable: ownSheet?.collectorFarmerPayable ?? null,
    collectorFarmerPayable: ownSheet?.collectorFarmerPayable ?? null,
    collectorFarmerDeductions: ownSheet?.collectorFarmerDeductions ?? 0,
    collectorFarmerOtherDeductions: ownSheet?.collectorFarmerOtherDeductions ?? 0,
    collectorFarmerEjoheza: ownSheet?.collectorFarmerEjoheza ?? 0,
    collectorEjohezaAmount: ownSheet?.collectorEjohezaAmount ?? null,
    collectorEjohezaLiters: ownSheet?.collectorEjohezaLiters ?? 0,
    collectorFarmerTransport: isCollector ? (ownSheet ? ownSheet.collectorFarmerTransport : 0) : 0,
    collectorTransportIsComplete: isCollector ? (ownSheet?.collectorTransportIsComplete ?? true) : true,
    collectorFarmersValidLiters: ownSheet?.collectorFarmersValidLiters ?? 0,
    collectorSurplusLiters: ownSheet?.collectorSurplusLiters ?? 0,
    collectorSurplusAmount: ownSheet?.collectorSurplusAmount ?? null,
    collectorPayable: paymentView?.collectorPayable ?? null,
    collectorPayableFromBreakdown: paymentView?.collectorPayableFromBreakdown ?? null,
    collectorIsReconciled: paymentView?.isReconciled ?? null,
    collectorAccountingComplete: ownSheet?.accountingComplete ?? null,
    collectorAccountingMissingInputs: ownSheet?.accountingMissingInputs ?? [],
    collectorSettlementTotal: paymentView?.settlementTotal ?? null,
    nyirayoMilkValue: ownSheet?.nyirayoMilkValue ?? null,
    farmersMilkValue: ownSheet?.farmersMilkValue ?? null,
    nyirayoBaseDifference: ownSheet?.nyirayoBaseDifference ?? null,
    transportAmount: isCollector ? (ownSheet?.transportAmount ?? 0) : 0,
    farmerDeductions: isCollector ? (ownSheet?.farmerOtherDeductions ?? 0) : Number(totalDeductions || 0),
    farmerOtherDeductions: isCollector
      ? (ownSheet?.farmerOtherDeductions ?? 0)
      : isDairy
        ? dairyFarmerOtherDeductions
        : Number(farmerTotals.reduce((sum, farmer) => sum + Number(farmer.otherDeductions || 0), 0).toFixed(2)),
    farmerEjoheza: isCollector
      ? (ownSheet?.collectorFarmerEjoheza ?? 0)
      : isDairy ? totalFarmerEjoheza : 0,
    retainedNoAccountFarmerAmount: isCollector ? (ownSheet?.retainedNoAccountFarmerAmount ?? null) : (settlementAccounting ? settlementAccounting.ownerGrossReconciliation.retainedNoAccountFarmerAmount : null),
    unaccountedFarmersPool: isCollector ? (ownSheet?.unaccountedFarmersPool ?? null) : (settlementAccounting ? settlementAccounting.ownerGrossReconciliation.retainedNoAccountFarmerAmount : null),
    nyirayoOperationalMargin: isCollector ? (ownSheet?.nyirayoOperationalMargin ?? null) : (settlementAccounting ? settlementAccounting.ownerGrossReconciliation.operationalMargin : null),
    nyirayoTotalAfterOperations: isCollector ? (ownSheet?.nyirayoTotalAfterOperations ?? null) : (settlementAccounting ? settlementAccounting.ownerGrossReconciliation.totalAfterOperations : null),
    farmerTransportTotal: isCollector ? (ownSheet?.farmerTransportTotal ?? totalTransport) : 0,
    farmerDeductionsTotal: isCollector ? (ownSheet?.farmerDeductionsTotal ?? Number(totalDeductions || 0)) : Number(totalDeductions || 0),
    farmerPayableTotal: isCollector ? (ownSheet?.farmerPayableTotal ?? netAmount) : netAmount,
    accountRoutedPayable: ownSheet?.accountRoutedPayable ?? (settlementAccounting ? settlementAccounting.accountRoutedPayable : null),
    ownerListRoutedPayable: ownSheet?.ownerListRoutedPayable ?? (settlementAccounting ? settlementAccounting.ownerListRoutedPayable : null),
    nyirayoRecordedMilkValue: ownSheet?.nyirayoRecordedMilkValue ?? ownSheet?.nyirayoMilkValue ?? (settlementAccounting ? settlementAccounting.ownerGrossReconciliation.nyirayoRecordedMilkValue : null),
    farmersComparisonMilkValue: ownSheet?.farmersComparisonMilkValue ?? ownSheet?.farmersMilkValue ?? (settlementAccounting ? settlementAccounting.ownerGrossReconciliation.farmersComparisonMilkValue : null),
    nyirayoMilkDifference: ownSheet?.nyirayoMilkDifference ?? ownSheet?.nyirayoBaseDifference ?? (settlementAccounting ? settlementAccounting.ownerGrossReconciliation.nyirayoMilkDifference : null),
    nyirayoTransportAmount: isCollector ? (ownSheet?.nyirayoTransportAmount ?? ownSheet?.transportAmount ?? 0) : 0,
    nyirayoDeductionsAmount: isCollector ? (ownSheet?.nyirayoDeductionsAmount ?? ownSheet?.farmerDeductions ?? 0) : Number(totalDeductions || 0),
    nyirayoOwnAccountingBalance: ownSheet?.nyirayoOwnAccountingBalance ?? ownSheet?.nyirayoOperationalMargin ?? (settlementAccounting ? settlementAccounting.ownerGrossReconciliation.nyirayoOwnAccountingBalance : null),
    ownerNameListFarmerSettlementAmount: ownSheet?.ownerNameListFarmerSettlementAmount ?? ownSheet?.retainedNoAccountFarmerAmount ?? (settlementAccounting ? settlementAccounting.ownerGrossReconciliation.ownerNameListFarmerSettlementAmount : null),
    nyirayoTotalWithOwnerList: ownSheet?.nyirayoTotalWithOwnerList ?? ownSheet?.nyirayoTotalAfterOperations ?? (settlementAccounting ? settlementAccounting.ownerGrossReconciliation.nyirayoTotalWithOwnerList : null),
    collectorSettlementRow,
    collectorSettlementRows: sortAccountingRows(collectorSettlementRows, filters.sortBy, filters.sortDirection),
    ownerSettlementRow,
    settlementAccountingStatus,
    collectorEntries,
    collectorProfile: (isCollector || isDairy) ? {
      name: profile.name,
      nationalId: profile.nationalId || null,
      accountNumber: profile.accountNumber || null,
      phone: profile.phone || null,
    } : null,
    summaries: { farmerCount: farmerTotals.length, collectorRowCount: collectorSettlementRows.length },
  };
};

module.exports = { formatDate, getPeriodRange, normalizeFilters, sortAccountingRows, calculateCollectorBalanceSheet, projectSettlementRow, buildDairyCollectorSettlementRows, getSummary };
