const test = require('node:test');
const assert = require('node:assert/strict');

const Reports = require('../lib/services/monthly-report-service.js');
const ReportRepository = require('../lib/repositories/reportRepository.js');
const CollectorMilkRepository = require('../lib/repositories/collectorMilkRepository.js');

const farmerRows = [{
  farmerId: 1,
  farmerName: 'Aline',
  village: 'North Site',
  phone: null,
  nationalId: null,
  accountNumber: null,
  collectionCenter: 'North Site',
  totalMorning: 85,
  totalEvening: 0,
  totalVolume: 85,
  grossAmount: 34000,
  totalTransport: 2500,
  totalDeductions: 1500,
  otherDeductions: 1500,
  advanceDeductions: 0,
  umwendaDeductions: 0,
  netAmount: 30000,
}];

const collectorEntry = {
  date: '2026-06-01',
  volumeLiters: 100,
  effectiveVolumeLiters: 90,
  farmerLostLiters: 10,
  pricePerLiter: 400,
  status: 'valid',
};

test('collector milk repository exports its report mapper and preserves PostgreSQL date-only values', () => {
  const mapped = CollectorMilkRepository.mapRow({
    id: 12,
    owner_user_id: 42,
    collection_date: new Date(2026, 9, 2),
    volume_liters: 100,
    price_per_liter: 400,
    status: 'valid',
    valid_volume_liters: 100,
    farmer_lost_liters: 10,
  });

  assert.equal(mapped.date, '2026-10-02');
  assert.equal(mapped.effectiveVolumeLiters, 100);
  assert.equal(mapped.grossAmount, 40000);
});

test('collector entry query resolves effective historical prices in one owner-scoped query', () => {
  const query = ReportRepository.buildCollectorEntriesQuery({
    ownerUserId: 42,
    startDate: '2026-10-01',
    endDate: '2026-10-15',
  });

  assert.match(query.text, /cm\.owner_user_id = \$1/);
  assert.match(query.text, /collector_milk_prices p/);
  assert.match(query.text, /p\.effective_date <= cm\.date/);
  assert.match(query.text, /ORDER BY p\.effective_date DESC, p\.id DESC LIMIT 1/);
  assert.deepEqual(query.values, [42, '2026-10-01', '2026-10-15']);
});

test('Collector price history preserves ISO dates returned as PostgreSQL Date objects', async () => {
  const effectiveDate = new Date(2026, 9, 7);
  const ownerUserId = 42;
  const rows = [{ id: 3, owner_user_id: ownerUserId, price_per_liter: '400.00', effective_date: effectiveDate }];
  const list = await CollectorMilkRepository.getPrices(ownerUserId, async () => ({ rows }));
  const atDate = await CollectorMilkRepository.getPriceAtDate({
    ownerUserId,
    date: '2026-10-10',
    runQuery: async () => ({ rows }),
  });

  assert.equal(list[0].effectiveDate, '2026-10-07');
  assert.equal(atDate.effectiveDate, '2026-10-07');
  assert.equal(list[0].pricePerLiter, 400);
});

const reportRepository = ({ accountType = 'COLLECTOR', links = [], allowed = [], profiles = [], entries = [collectorEntry], ...overrides } = {}) => ({
  getTotalFarmers: async () => 1,
  getPeriodTotals: async () => ({ totalMorning: 85, totalEvening: 0, totalVolume: 85, totalAmount: 34000 }),
  getTodayTotals: async () => ({ todayMorning: 0, todayEvening: 0, todayTotal: 0, todayAmount: 0 }),
  getTotalDeductions: async () => 1500,
  getCurrentCenterPrice: async () => ({ pricePerLiter: 400 }),
  getFarmerTotals: async ({ ownerUserId }) => ownerUserId === 99 ? farmerRows : farmerRows,
  getUserProfile: async (id) => ({ id, name: 'Collector A', accountType: id === 77 ? accountType : 'COLLECTOR', nationalId: null, accountNumber: null, phone: null }),
  getCollectorEntries: async () => entries,
  getCollectorPriceAtDate: async () => null,
  getFarmerValidLitersByDate: async () => new Map([['2026-06-01', 85]]),
  getDairyCollectorTotals: async () => [...new Set(links.map((link) => Number(link.collectorUserId)))]
    .filter((collectorUserId) => allowed.map(Number).includes(collectorUserId))
    .map((collectorUserId) => {
      const profile = profiles.find((item) => Number(item.id) === collectorUserId);
      const entry = entries.find((item) => item.status !== 'cancelled');
      return {
        collectorUserId,
        name: profile?.name || 'Collector',
        assignedFarmerCount: links.filter((link) => Number(link.collectorUserId) === collectorUserId).length,
        totalVolume: Number(entry?.effectiveVolumeLiters || 0),
        grossAmount: Number(entry?.effectiveVolumeLiters || 0) * Number(entry?.pricePerLiter || 0),
      };
    }),
  getDairyCollectorLinks: async () => links,
  getAllowedCollectorIds: async () => allowed,
  getCollectorProfiles: async () => new Map(profiles.map((profile) => [profile.id, profile])),
  ...overrides,
});

test('Collector Ukwezi routes net amounts under 3,000 RWF to Owner and keeps 3,000 eligible', async () => {
  const farmers = [
    { farmerId: 1, farmerName: 'Below threshold', accountNumber: 'RW-0001', totalVolume: 10, grossAmount: 3999, totalDeductions: 1000, totalTransport: 0, netAmount: 2999 },
    { farmerId: 2, farmerName: 'At threshold', accountNumber: 'RW-0002', totalVolume: 10, grossAmount: 4000, totalDeductions: 1000, totalTransport: 0, netAmount: 3000 },
    { farmerId: 3, farmerName: 'No account', accountNumber: null, totalVolume: 10, grossAmount: 2500, totalDeductions: 1000, totalTransport: 0, netAmount: 1500 },
  ];
  const balance = await Reports.calculateCollectorBalanceSheet({
    collectorUserId: 42,
    farmerTotals: farmers,
    rangeStart: '2026-10-01',
    rangeEnd: '2026-10-15',
    repository: {
      getCollectorEntries: async () => [{ date: '2026-10-01', volumeLiters: 30, effectiveVolumeLiters: 30, pricePerLiter: 400, status: 'valid' }],
      getCollectorPriceAtDate: async () => null,
      getFarmerValidLitersByDate: async () => new Map([['2026-10-01', 30]]),
    },
  });

  assert.equal(balance.accountRoutedPayable, 3000);
  assert.equal(balance.ownerListRoutedPayable, 4499);
  assert.equal(balance.retainedNoAccountFarmerAmount, 4499);
  assert.equal(balance.farmerPayableTotal, 7499);

  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { periodType: 'first-half', month: 10, year: 2026 },
    repository: reportRepository({
      entries: [{ date: '2026-10-01', volumeLiters: 30, effectiveVolumeLiters: 30, pricePerLiter: 400, status: 'valid' }],
      getFarmerTotals: async () => farmers,
      getFarmerValidLitersByDate: async () => new Map([['2026-10-01', 30]]),
      getFarmerValidTotalsByDate: async () => new Map([['2026-10-01', { validLiters: 30, originalLiters: 30, lostLiters: 0 }]]),
      getOwnerIfishiHistory: async () => [{ validVolumeLiters: 30, pricePerLiter: 400, grossAmount: 12000 }],
    }),
    settlementRepository: { getPeriodFinancials: async () => ({ settlements: [], repayments: [], debts: [] }) },
  });

  assert.equal(summary.settlementAccounting.expectedFarmerPayable, 7499);
  assert.equal(summary.settlementAccounting.accountRoutedPayable, 3000);
  assert.equal(summary.settlementAccounting.ownerListRoutedPayable, 4499);
  assert.equal(summary.farmerPayments[0].settlement.saccoEligible, false);
  assert.equal(summary.farmerPayments[0].settlement.saccoDistributionInstruction, 0);
  assert.equal(summary.farmerPayments[0].settlement.retainedUnpaidAmount, 2999);
});

test('period resolution preserves monthly, daily, and half-month report ranges', () => {
  const now = new Date(2026, 5, 20);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'monthly', month: 6, year: 2026, now }), ['2026-06-01', '2026-06-30']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'daily', now }), ['2026-06-20', '2026-06-20']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'first-half', month: 6, year: 2026, now }), ['2026-06-01', '2026-06-15']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'yearly', year: 2026, now }), ['2026-01-01', '2026-12-31']);
});

test('current half-month uses Africa/Kigali dates while explicit historical halves remain selectable', () => {
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'current-half', now: new Date('2026-10-14T21:59:00.000Z') }), ['2026-10-01', '2026-10-15']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'current-half', now: new Date('2026-10-15T22:00:00.000Z') }), ['2026-10-16', '2026-10-31']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'current-half', now: new Date('2026-10-31T22:00:00.000Z') }), ['2026-11-01', '2026-11-15']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'first-half', month: 9, year: 2026, now: new Date('2026-10-15T22:00:00.000Z') }), ['2026-09-01', '2026-09-15']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'second-half', month: 9, year: 2026, now: new Date('2026-10-15T22:00:00.000Z') }), ['2026-09-16', '2026-09-30']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'first-half', month: 9, now: new Date('2026-10-15T22:00:00.000Z') }), ['2026-09-16', '2026-09-30']);
});

test('Ukwezi sort orders server-calculated accounting rows without changing values or totals', () => {
  const rows = [
    { farmerId: 2, farmerName: 'Bella', totalVolume: 25, netAmount: 8000 },
    { farmerId: 1, farmerName: 'Aline', totalVolume: 10, netAmount: 4000 },
  ];
  const byName = Reports.sortAccountingRows(rows, 'name', 'asc');
  const byVolume = Reports.sortAccountingRows(rows, 'volume', 'desc');
  const byPayable = Reports.sortAccountingRows(rows, 'payable', 'asc');

  assert.deepEqual(byName.map((row) => row.farmerName), ['Aline', 'Bella']);
  assert.deepEqual(byVolume.map((row) => row.totalVolume), [25, 10]);
  assert.deepEqual(byPayable.map((row) => row.netAmount), [4000, 8000]);
  assert.equal(rows.reduce((sum, row) => sum + row.totalVolume, 0), byName.reduce((sum, row) => sum + row.totalVolume, 0));
  assert.equal(rows[0].netAmount, 8000);
  assert.deepEqual(Reports.sortAccountingRows(rows, null, 'desc'), rows);
  assert.equal(Reports.normalizeFilters({ sortBy: 'total_volume' }).sortBy, null);
});

test('Ukwezi half-month boundaries override browser-supplied custom ranges', () => {
  assert.deepEqual(Reports.getPeriodRange({
    periodType: 'first-half',
    month: 2,
    year: 2024,
    startDate: '2024-02-01',
    endDate: '2024-02-29',
    now: new Date('2026-10-07T00:00:00.000Z'),
  }), ['2024-02-01', '2024-02-15']);
  assert.deepEqual(Reports.getPeriodRange({
    periodType: 'monthly',
    month: 2,
    year: 2024,
    startDate: '2024-02-03',
    endDate: '2024-02-09',
  }), ['2024-02-03', '2024-02-09']);
});

test('monthly summary applies owner totals, deductions, center pricing, and farmer net calculation', async () => {
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    actorId: 42,
    query: { startDate: '2026-06-01', endDate: '2026-06-30', collectionCenter: 'North Site' },
    repository: reportRepository(),
  });
  assert.equal(summary.totalFarmers, 1);

  assert.equal(summary.totalVolume, 85);
  assert.equal(summary.totalDeductions, 1500);
  assert.equal(summary.totalTransport, 2500);
  assert.equal(summary.totalRevenueMonth, 34000);
  assert.equal(summary.netAmount, 30000);
  assert.equal(summary.farmerPayments[0].netAmount, 30000);
  assert.equal(summary.pricePerLiter, 400);
});

test('Ukwezi half-month reconciliation separates retained, cash, SACCO, and carried debt', async () => {
  const activeFarmers = [
    { farmerId: 1, farmerName: 'No SACCO details', accountNumber: null, totalVolume: 10, grossAmount: 4000, totalTransport: 0, totalDeductions: 0, milkValueComplete: true, transportIsComplete: true },
    { farmerId: 2, farmerName: 'SACCO farmer', accountNumber: 'RW-12345', totalVolume: 5, grossAmount: 4000, totalTransport: 0, totalDeductions: 0, milkValueComplete: true, transportIsComplete: true },
    { farmerId: 3, farmerName: 'No activity', accountNumber: null, totalVolume: 0, grossAmount: 0, totalTransport: 0, totalDeductions: 0, milkValueComplete: true, transportIsComplete: true },
  ];
  const dairyRepository = {
    ...reportRepository({ accountType: 'COLLECTION_CENTER' }),
    getTotalFarmers: async () => 3,
    getPeriodTotals: async () => ({ totalVolume: 15, totalAmount: 8000 }),
    getFarmerTotals: async () => activeFarmers,
    getMilkLossRecords: async () => [],
  };
  const settlementRepository = {
    getPeriodFinancials: async ({ rangeStart, rangeEnd }) => ({
      settlements: rangeStart === '2026-10-01' ? [
        { farmer_id: 1, payment_type: 'CASH', amount: 1000, settled_amount: 0, status: 'APPROVED' },
        { farmer_id: 1, payment_type: 'CASH', amount: 500, settled_amount: 500, status: 'CONFIRMED' },
      ] : [],
      repayments: rangeStart === '2026-10-01' ? [{ farmer_id: 1, amount: 200 }] : [{ farmer_id: 1, amount: 100 }],
      debts: [{
        farmer_id: 1,
        opening_balance: 1000,
        period_start: '2026-09-16',
        total_repaid: 300,
        legacy_unallocated_repayments: 0,
        repaid_before_start: rangeEnd === '2026-10-15' ? 0 : 200,
        repaid_through_end: rangeEnd === '2026-10-15' ? 200 : 300,
      }],
    }),
  };

  const firstHalf = await Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'first-half', month: 10, year: 2026 },
    repository: dairyRepository,
    settlementRepository,
  });
  const accounting = firstHalf.settlementAccounting;
  assert.equal(firstHalf.rangeStart, '2026-10-01');
  assert.equal(firstHalf.rangeEnd, '2026-10-15');
  assert.equal(firstHalf.totalRevenueMonth, 8000);
  assert.equal(firstHalf.farmerPayments.length, 2);
  assert.equal(firstHalf.farmerPayments[0].netAmount, 4000);
  assert.equal(accounting.farmerGross, 8000);
  assert.equal(accounting.saccoEligiblePayable, 4000);
  assert.equal(accounting.saccoDistributionInstruction, 4000);
  assert.equal(accounting.retainedUnpaidAmount, 3300);
  assert.equal(accounting.cashApprovedAmount, 1500);
  assert.equal(accounting.cashConfirmedAmount, 500);
  assert.equal(accounting.debtRepaymentAmount, 200);
  assert.equal(accounting.openingDebt, 1000);
  assert.equal(accounting.outstandingDebt, 800);
  assert.equal(accounting.farmers.find((farmer) => farmer.farmerId === 1).settlement.openingDebt, 1000);
  assert.equal(accounting.farmers.find((farmer) => farmer.farmerId === 1).settlement.closingDebt, 800);
  assert.equal(accounting.unexplainedDiscrepancy, 0);
  assert.equal(accounting.debtRepaymentAmount + accounting.cashConfirmedAmount + accounting.retainedUnpaidAmount + accounting.saccoDistributionInstruction, 8000);
  assert.equal(accounting.ownerGrossReconciliation.discrepancy, 0);
  assert.equal(accounting.farmers.some((farmer) => farmer.farmerId === 3), false);

  const overpayment = await Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'first-half', month: 10, year: 2026 },
    repository: dairyRepository,
    settlementRepository: {
      getPeriodFinancials: async () => ({
        settlements: [{ farmer_id: 1, payment_type: 'CASH', amount: 4300, settled_amount: 4300, status: 'CONFIRMED' }],
        repayments: [],
        debts: [],
      }),
    },
  });
  assert.equal(overpayment.settlementAccounting.unexplainedDiscrepancy, -300);

  const secondHalf = await Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'second-half', month: 10, year: 2026 },
    repository: dairyRepository,
    settlementRepository,
  });
  assert.equal(secondHalf.rangeStart, '2026-10-16');
  assert.equal(secondHalf.rangeEnd, '2026-10-31');
  assert.equal(secondHalf.settlementAccounting.debtRepaymentAmount, 100);
  assert.equal(secondHalf.settlementAccounting.openingDebt, 800);
  assert.equal(secondHalf.settlementAccounting.outstandingDebt, 700);
  assert.equal(secondHalf.settlementAccounting.saccoDistributionInstruction, 4000);
});

test('manual cash paid to a SACCO-eligible farmer reduces SACCO instruction without changing historical payable', async () => {
  const activeFarmers = [
    { farmerId: 2, farmerName: 'SACCO farmer', accountNumber: 'RW-12345', totalVolume: 5, grossAmount: 4000, totalTransport: 0, totalDeductions: 0, milkValueComplete: true, transportIsComplete: true },
  ];
  const dairyRepository = {
    ...reportRepository({ accountType: 'COLLECTION_CENTER' }),
    getTotalFarmers: async () => 1,
    getPeriodTotals: async () => ({ totalVolume: 5, totalAmount: 4000 }),
    getFarmerTotals: async () => activeFarmers,
    getMilkLossRecords: async () => [],
  };
  const summary = await Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'first-half', month: 10, year: 2026 },
    repository: dairyRepository,
    settlementRepository: {
      getPeriodFinancials: async () => ({
        settlements: [{ farmer_id: 2, payment_type: 'CASH', amount: 500, settled_amount: 500, status: 'CONFIRMED' }],
        repayments: [],
        debts: [],
      }),
    },
  });

  assert.equal(summary.settlementAccounting.expectedFarmerPayable, 4000);
  assert.equal(summary.settlementAccounting.cashConfirmedAmount, 500);
  assert.equal(summary.settlementAccounting.saccoDistributionInstruction, 3500);
  assert.equal(summary.settlementAccounting.unexplainedDiscrepancy, 0);
  assert.equal(summary.farmerPayments[0].netAmount, 4000);
});

test('Ukwezi reports do not trigger automatic Igipande deductions or expose Igipande accounting', async () => {
  let generationAttempts = 0;
  const settlementRepository = {
    getPeriodFinancials: async () => ({ settlements: [], repayments: [], debts: [] }),
    ensureIgipandePeriod: async () => { generationAttempts += 1; throw new Error('Retired automatic deduction path was called.'); },
  };
  const summary = await Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'second-half', month: 11, year: 2026 },
    repository: reportRepository({ accountType: 'COLLECTION_CENTER' }),
    settlementRepository,
  });

  assert.equal(generationAttempts, 0);
  assert.equal(summary.settlementAccounting.igipandeChargeAmount, undefined);
  assert.equal(summary.settlementAccounting.igipandeRecoveryAmount, undefined);
});

test('missing settlement tables preserve core Ukwezi and explicitly mark settlement accounting unavailable', async () => {
  const summary = await Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'first-half', month: 10, year: 2026 },
    repository: reportRepository({ accountType: 'COLLECTION_CENTER' }),
    settlementRepository: {
      getPeriodFinancials: async () => { throw Object.assign(new Error('relation does not exist'), { code: '42P01' }); },
    },
  });
  assert.equal(summary.totalRevenueMonth, 34000);
  assert.equal(summary.settlementAccounting, null);
  assert.equal(summary.settlementAccountingStatus, 'MIGRATION_REQUIRED');

  const missingPeriodColumns = await Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'first-half', month: 10, year: 2026 },
    repository: reportRepository({ accountType: 'COLLECTION_CENTER' }),
    settlementRepository: {
      getPeriodFinancials: async () => {
        throw Object.assign(new Error('column r.period_start does not exist'), { code: '42703' });
      },
    },
  });
  assert.equal(missingPeriodColumns.totalRevenueMonth, 34000);
  assert.equal(missingPeriodColumns.settlementAccounting, null);
  assert.equal(missingPeriodColumns.settlementAccountingStatus, 'MIGRATION_REQUIRED');

  await assert.rejects(() => Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'first-half', month: 10, year: 2026 },
    repository: reportRepository({ accountType: 'COLLECTION_CENTER' }),
    settlementRepository: {
      getPeriodFinancials: async () => { throw Object.assign(new Error('connection lost'), { code: '08006' }); },
    },
  }), { code: '08006' });

  await assert.rejects(() => Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'first-half', month: 10, year: 2026 },
    repository: reportRepository({ accountType: 'COLLECTION_CENTER' }),
    settlementRepository: {
      getPeriodFinancials: async () => {
        throw Object.assign(new Error('column f.phone does not exist'), { code: '42703' });
      },
    },
  }), { code: '42703' });
});

test('settlement reconciliation exposes a mismatch between Owner Ifishi gross and collector-sheet allocation', async () => {
  const repository = {
    ...reportRepository(),
    getOwnerIfishiHistory: async () => [{ validVolumeLiters: 95, pricePerLiter: 400, grossAmount: 38000 }],
  };
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { periodType: 'first-half', month: 6, year: 2026 },
    repository,
    settlementRepository: { getPeriodFinancials: async () => ({ settlements: [], repayments: [], debts: [] }) },
  });
  assert.equal(summary.ownerGeneratedGross, 38000);
  assert.equal(summary.settlementAccounting.ownerGrossReconciliation.ownerGross, 38000);
  assert.equal(summary.settlementAccounting.ownerGrossReconciliation.farmerGross, 34000);
  assert.equal(summary.settlementAccounting.ownerGrossReconciliation.surplus, 2000);
  assert.equal(summary.settlementAccounting.ownerGrossReconciliation.discrepancy, 2000);
});

test('collector report reconciles historical milk, farmer payable, transport, deductions, and surplus', async () => {
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { startDate: '2026-06-01', endDate: '2026-06-30' },
    repository: reportRepository(),
  });
  const settlement = summary.collectorSettlementRow;
  assert.equal(settlement.collectorGross, 36000);
  assert.equal(settlement.collectorTotalFarmersPayable, 30000);
  assert.equal(settlement.collectorFarmerMilkValue, 34000);
  assert.equal(settlement.collectorSurplusLiters, 5);
  assert.equal(settlement.collectorSurplusAmount, 2000);
  assert.equal(settlement.ejohezaDeductions, 4500);
  assert.equal(settlement.collectorPayable, 0);
  assert.equal(settlement.collectorPayableFromBreakdown, 0);
  assert.equal(settlement.isReconciled, true);
  assert.equal(summary.ownerGeneratedGross, 36000);
  assert.equal(summary.ownerGeneratedVolume, 90);
  assert.equal(summary.totalRevenueMonth, 36000);
  assert.equal(summary.totalDeductionsMonth, 6000);
  assert.equal(summary.netRevenueMonth, 0);
  assert.equal(summary.ownerSettlementRow.name, 'Collector A');
  assert.equal(summary.ownerSettlementRow.totalVolume, 90);
  assert.equal(summary.ownerSettlementRow.grossAmount, 36000);
  assert.equal(summary.ownerSettlementRow.totalDeductions, 34000);
  assert.equal(summary.ownerSettlementRow.otherDeductions, 1500);
  assert.equal(summary.ownerSettlementRow.farmerPayable, 30000);
  assert.equal(summary.ownerSettlementRow.netAmount, 1500);
  assert.equal(summary.ownerSettlementRow.isOwner, true);
});

test('Ukwezi owner settlement prices only owner milk and reconciles farmer payable independently', async () => {
  const ownerEntry = {
    ...collectorEntry,
    date: '2026-10-01',
    volumeLiters: 50,
    effectiveVolumeLiters: 50,
    validVolumeLiters: 50,
    farmerLostLiters: 0,
    pricePerLiter: 400,
  };
  const farmer = {
    ...farmerRows[0],
    farmerId: 7,
    totalVolume: 19,
    grossAmount: 7600,
    totalTransport: 0,
    totalDeductions: 0,
    otherDeductions: 0,
    transportIsComplete: true,
    netAmount: 7600,
  };
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { periodType: 'first-half', month: '10', year: '2026' },
    now: new Date('2026-10-10T12:00:00.000Z'),
    repository: {
      ...reportRepository({ entries: [ownerEntry] }),
      getPeriodTotals: async () => ({ totalVolume: 19, totalAmount: 7600 }),
      getFarmerTotals: async () => [farmer],
      getCollectorEntries: async () => [ownerEntry],
      getFarmerValidLitersByDate: async () => new Map([['2026-10-02', 19]]),
      getFarmerValidTotalsByDate: async () => new Map([['2026-10-02', { validLiters: 19, grossAmount: 7600, originalLiters: 19, lostLiters: 0 }]]),
    },
  });

  assert.equal(summary.ownerSettlementRow.totalVolume, 50);
  assert.equal(summary.ownerSettlementRow.pricePerLiter, 400);
  assert.equal(summary.ownerSettlementRow.grossAmount, 20000);
  assert.equal(summary.ownerSettlementRow.totalDeductions, 7600);
  assert.equal(summary.ownerSettlementRow.otherDeductions, 0);
  assert.equal(summary.ownerSettlementRow.farmerPayable, 7600);
  assert.equal(summary.ownerSettlementRow.netAmount, 9900);
  assert.equal(summary.collectorFarmerMilkValue, 7600);
  assert.equal(summary.collectorSurplusAmount, 12400);
  assert.equal(summary.collectorPayable, 9900);
  assert.equal(summary.collectorFarmerTransport, 0);
  assert.equal(summary.collectorIsReconciled, true);
});

test('Collector settlement stays unavailable when historical transport snapshots are missing', async () => {
  const repository = reportRepository();
  repository.getFarmerTotals = async () => [{
    ...farmerRows[0],
    totalTransport: null,
    transportIsComplete: false,
    netAmount: null,
  }];
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { month: '6', year: '2026', periodType: 'first-half' },
    repository,
    now: new Date('2026-06-10T00:00:00.000Z'),
  });

  assert.equal(summary.farmerPayments[0].transportIsComplete, false);
  assert.equal(summary.farmerPayments[0].totalTransport, null);
  assert.equal(summary.farmerPayments[0].netAmount, null);
  assert.equal(summary.collectorFarmerTransport, null);
  assert.equal(summary.ownerSettlementRow.totalTransport, null);
  assert.equal(summary.collectorPayable, null);
  assert.equal(summary.collectorIsReconciled, null);
  assert.equal(summary.collectorTransportIsComplete, false);
  assert.equal(summary.collectorAccountingComplete, false);
  assert.deepEqual(summary.collectorAccountingMissingInputs, ['farmer_transport_snapshot']);
});

test('collector report leaves owner gross and surplus unknown when no effective price exists', async () => {
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { startDate: '2026-06-01', endDate: '2026-06-30' },
    repository: reportRepository({ entries: [{ ...collectorEntry, pricePerLiter: 0 }] }),
  });

  assert.equal(summary.ownerGeneratedVolume, 90);
  assert.equal(summary.ownerGeneratedGross, null);
  assert.equal(summary.collectorGross, null);
  assert.equal(summary.collectorSurplusAmount, null);
  assert.equal(summary.collectorPayable, null);
  assert.equal(summary.collectorPayableFromBreakdown, null);
  assert.equal(summary.collectorIsReconciled, null);
  assert.deepEqual(summary.collectorAccountingMissingInputs, ['owner_historical_price']);
});

test('missing historical farmer prices keep farmer and owner accounting incomplete', async () => {
  const query = ReportRepository.buildFarmerTotalsQuery({ ownerUserId: 42, rangeStart: '2026-06-01', rangeEnd: '2026-06-15' });
  assert.match(query.text, /unpriced_valid_count/);
  assert.match(query.text, /prices\.effective_date <= mr\.date/);
  assert.match(query.text, /COALESCE\(NULLIF\(mr\.price_per_liter, 0\), ccp\.price_per_liter, NULLIF\(cc\.price_per_liter, 0\), 400\)/);
  const farmer = ReportRepository.mapFarmerRow({
    farmerId: 7,
    farmerName: 'Unpriced Farmer',
    totalVolume: 10,
    grossAmount: null,
    pricedVolumeAmount: 0,
    unpricedValidCount: 1,
    totalTransport: 0,
    transportIncompleteCount: 0,
    totalDeductions: 0,
  });
  assert.equal(farmer.milkValueComplete, false);
  assert.equal(farmer.pricePerLiter, null);
  assert.equal(farmer.grossAmount, null);
  assert.equal(farmer.netAmount, null);

  const ownerEntry = { ...collectorEntry, validVolumeLiters: 90, pricePerLiter: 400 };
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { periodType: 'first-half', month: '6', year: '2026' },
    repository: {
      ...reportRepository({ entries: [ownerEntry] }),
      getFarmerTotals: async () => [{ ...farmer, totalVolume: 10, totalDeductions: 0, totalTransport: 0, transportIsComplete: true }],
      getCollectorEntries: async () => [ownerEntry],
      getFarmerValidLitersByDate: async () => new Map([['2026-06-01', 10]]),
      getFarmerValidTotalsByDate: async () => new Map([['2026-06-01', { validLiters: 10, originalLiters: 10, lostLiters: 0 }]]),
    },
    settlementRepository: { getPeriodFinancials: async () => ({ settlements: [], repayments: [], debts: [] }) },
  });
  assert.equal(summary.ownerGeneratedGross, 36000);
  assert.equal(summary.collectorFarmerMilkValue, null);
  assert.equal(summary.collectorFarmerPayable, null);
  assert.equal(summary.collectorPayable, null);
  assert.equal(summary.collectorAccountingComplete, false);
  assert.equal(summary.settlementAccounting.expectedFarmerPayable, null);
  assert.equal(summary.settlementAccounting.saccoDistributionInstruction, null);
  assert.equal(summary.settlementAccounting.retainedUnpaidAmount, null);
  assert.equal(summary.settlementAccounting.unexplainedDiscrepancy, null);
  assert.deepEqual(summary.collectorAccountingMissingInputs, ['farmer_historical_price']);
});

test('farmer-by-day totals do not substitute a current price for missing historical value', async () => {
  const totals = await ReportRepository.getFarmerValidTotalsByDate({
    ownerUserId: 42,
    rangeStart: '2026-06-16',
    rangeEnd: '2026-06-30',
    runQuery: async (text, values) => {
      assert.deepEqual(values, [42, '2026-06-16', '2026-06-30']);
      assert.match(text, /unpriced_valid_count/);
      assert.match(text, /COALESCE\(NULLIF\(mr\.price_per_liter, 0\), ccp\.price_per_liter, NULLIF\(cc\.price_per_liter, 0\), 400\)/);
      return { rows: [{ date: '2026-06-20', valid_liters: 10, original_liters: 10, lost_liters: 0, gross_amount: 0, unpriced_valid_count: 1 }] };
    },
  });

  assert.equal(totals.get('2026-06-20').grossAmount, null);
  assert.equal(totals.get('2026-06-20').milkValueComplete, false);
});

test('half-month ukwezi range stays within the selected historical period for the chosen month and year', () => {
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'first-half', month: 2, year: 2024, now: new Date(2026, 9, 2) }), ['2024-02-01', '2024-02-15']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'second-half', month: 2, year: 2024, now: new Date(2026, 9, 2) }), ['2024-02-16', '2024-02-29']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'first-half', month: 6, year: 2025, now: new Date(2025, 5, 20) }), ['2025-06-01', '2025-06-15']);
});

test('center-filtered historical Collector Ukwezi keeps owner milk while scoping farmer payable', async () => {
  const centerCalls = [];
  const scopedFarmer = { ...farmerRows[0], totalVolume: 40, grossAmount: 16000, totalTransport: 1200, totalDeductions: 500, netAmount: 14300 };
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { periodType: 'first-half', month: '2', year: '2024', collectionCenter: 'North Site' },
    repository: {
      ...reportRepository({ entries: [{ ...collectorEntry, date: '2024-02-03', volumeLiters: 100, effectiveVolumeLiters: 100 }] }),
      getFarmerTotals: async () => [scopedFarmer],
      getCollectorEntries: async ({ startDate, endDate }) => {
        assert.deepEqual([startDate, endDate], ['2024-02-01', '2024-02-15']);
        return [{ ...collectorEntry, date: '2024-02-03', volumeLiters: 100, effectiveVolumeLiters: 100 }];
      },
      getFarmerValidLitersByDate: async (filters) => {
        centerCalls.push(filters);
        return new Map([['2024-02-03', 40]]);
      },
      getFarmerValidTotalsByDate: async (filters) => {
        centerCalls.push(filters);
        return new Map([['2024-02-03', { validLiters: 40, originalLiters: 40, lostLiters: 0, grossAmount: 16000 }]]);
      },
    },
  });

  assert.equal(summary.rangeStart, '2024-02-01');
  assert.equal(summary.rangeEnd, '2024-02-15');
  assert.equal(summary.ownerGeneratedVolume, 100);
  assert.equal(summary.collectorFarmersValidLiters, 40);
  assert.equal(summary.collectorSurplusLiters, 60);
  assert.equal(summary.collectorTotalFarmersPayable, 14300);
  assert.equal(summary.collectorFarmerTransport, 1200);
  assert.equal(summary.collectorFarmerDeductions, 500);
  assert.equal(summary.collectorIsReconciled, true);
  assert.deepEqual(centerCalls.map((filters) => filters.centerFilter), ['north site', 'north site']);
});

test('collection center dairy reports keep transport at zero and exclude the collector transport layer', async () => {
  const summary = await Reports.getSummary({
    ownerUserId: 77,
    query: { startDate: '2026-06-01', endDate: '2026-06-30' },
    repository: {
      ...reportRepository({ accountType: 'COLLECTION_CENTER' }),
      getUserProfile: async () => ({ id: 77, name: 'Dairy A', accountType: 'COLLECTION_CENTER', nationalId: null, accountNumber: null, phone: null }),
      getFarmerTotals: async () => [{
        farmerId: 1,
        farmerName: 'Abacunda A',
        totalVolume: 85,
        grossAmount: 34000,
        totalTransport: 0,
        totalDeductions: 1500,
        netAmount: 32500,
      }],
      getPeriodTotals: async () => ({ totalMorning: 85, totalEvening: 0, totalVolume: 85, totalAmount: 34000 }),
      getTotalDeductions: async () => 1500,
      getDairyCollectorTotals: async () => [],
    },
  });

  assert.equal(summary.totalTransport, 0);
  assert.equal(summary.totalTransportFeesMonth, 0);
  assert.equal(summary.collectorFarmerTransport, 0);
  assert.equal(summary.ownerSettlementRow.totalTransport, 0);
  assert.equal(summary.netRevenueMonth, 32500);
});

test('collector report settles a completely inactive period at zero without requiring a price', async () => {
  const emptyFarmerRows = farmerRows.map((farmer) => ({
    ...farmer,
    totalVolume: 0,
    grossAmount: 0,
    totalTransport: 0,
    totalDeductions: 0,
    netAmount: 0,
  }));
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { startDate: '2026-10-16', endDate: '2026-10-31' },
    repository: {
      ...reportRepository({ entries: [] }),
      getPeriodTotals: async () => ({ totalVolume: 0 }),
      getTotalDeductions: async () => 0,
      getFarmerTotals: async () => emptyFarmerRows,
    },
  });

  assert.equal(summary.ownerGeneratedVolume, 0);
  assert.equal(summary.ownerGeneratedGross, 0);
  assert.equal(summary.collectorPayable, 0);
  assert.equal(summary.collectorPayableFromBreakdown, 0);
  assert.equal(summary.collectorIsReconciled, true);
});

test('collector report reads farmer totals and deductions from only the assigned dairy scope', async () => {
  const calls = [];
  const repository = {
    ...reportRepository(),
    getUserProfile: async (id) => ({ id, name: 'Collector A', accountType: 'COLLECTOR' }),
    getCollectorDairyOwnerId: async (collectorUserId) => collectorUserId === 99 ? 42 : null,
    getTotalFarmers: async (input) => { calls.push(['farmers', input]); return 1; },
    getPeriodTotals: async (input) => { calls.push(['milk', input]); return { totalVolume: 85 }; },
    getTodayTotals: async (input) => { calls.push(['today', input]); return {}; },
    getTotalDeductions: async (input) => { calls.push(['deductions', input]); return 1500; },
    getFarmerTotals: async (input) => { calls.push(['farmerTotals', input]); return farmerRows; },
    getFarmerValidLitersByDate: async (input) => { calls.push(['validLiters', input]); return new Map([['2026-06-01', 85]]); },
  };

  await Reports.getSummary({ ownerUserId: 99, query: { periodType: 'current-half' }, repository, now: new Date(2026, 9, 2) });

  for (const [, input] of calls) {
    assert.equal(input.ownerUserId, 42);
    assert.equal(input.collectorUserId, 99);
  }
  assert.equal(calls.find(([name]) => name === 'validLiters')[1].ownerUserId, 42);
});

test('unassigned Collector settlement includes directly owned farmers without assignment filtering', async () => {
  const filters = {};
  const repository = {
    ...reportRepository(),
    getCollectorDairyOwnerId: async () => null,
    getTotalFarmers: async (input) => { filters.count = input; return 1; },
    getPeriodTotals: async (input) => { filters.milk = input; return { totalMorning: 85, totalEvening: 0, totalVolume: 85, totalAmount: 34000 }; },
    getTodayTotals: async (input) => { filters.today = input; return {}; },
    getTotalDeductions: async (input) => { filters.deductions = input; return 1500; },
    getFarmerTotals: async (input) => { filters.farmers = input; return farmerRows; },
    getFarmerValidLitersByDate: async (input) => { filters.validLiters = input; return new Map([['2026-06-01', 85]]); },
  };

  const summary = await Reports.getSummary({
    ownerUserId: 99,
    query: { startDate: '2026-06-01', endDate: '2026-06-30' },
    repository,
  });

  for (const key of ['count', 'milk', 'today', 'deductions', 'farmers']) {
    assert.equal(filters[key].ownerUserId, 99);
    assert.equal(filters[key].collectorUserId, null);
  }
  assert.equal(filters.validLiters.ownerUserId, 99);
  assert.equal(filters.validLiters.collectorUserId, null);
  assert.equal(summary.totalFarmers, 1);
  assert.equal(summary.farmerPayments.length, 1);
});

test('Dairy report returns owner-scoped Abacunda rows without Collector settlements', async () => {
  let collectorQueryCalled = false;
  const summary = await Reports.getSummary({
    ownerUserId: 77,
    query: { startDate: '2026-06-01', endDate: '2026-06-30' },
    repository: reportRepository({
      accountType: 'COLLECTION_CENTER',
      links: [],
      allowed: [],
      profiles: [],
      getFarmerTotals: async () => farmerRows,
      getDairyCollectorTotals: async () => { collectorQueryCalled = true; return []; },
    }),
  });

  assert.deepEqual(summary.collectorSettlementRows, []);
  assert.equal(summary.farmerPayments.length, 1);
  assert.equal(collectorQueryCalled, true);
  assert.equal(summary.farmerPayments[0].farmerId, farmerRows[0].farmerId);
  assert.equal(summary.farmerPayments[0].totalTransport, 0);

  assert.equal(summary.farmerPayments[0].netAmount, 32500);
});

test('Dairy reports scope every farmer and milk aggregate to the authenticated owner and selected Ikigo only', async () => {
  const filters = [];
  const repository = {
    ...reportRepository({ accountType: 'COLLECTION_CENTER' }),
    getUserProfile: async (id) => ({ id, name: 'Dairy A', accountType: 'COLLECTION_CENTER' }),
    getTotalFarmers: async (input) => { filters.push(input); return 0; },
    getPeriodTotals: async (input) => { filters.push(input); return {}; },
    getTodayTotals: async (input) => { filters.push(input); return {}; },
    getFarmerTotals: async (input) => { filters.push(input); return []; },
    getMilkLossRecords: async (input) => { filters.push(input); return []; },
    getDairyCollectorTotals: async (input) => { filters.push(input); return []; },
  };

  await Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'first-half', month: '10', year: '2026', collectionCenter: 'Latina' },
    repository,
  });

  assert.equal(filters.length, 6);
  for (const input of filters) {
    assert.equal(input.ownerUserId, 77);
    assert.equal(input.centerFilter, 'latina');
  }
});

test('collection-center summary deducts farmer deductions and excludes transport', async () => {
  const dairyRepository = {
    ...reportRepository({ accountType: 'COLLECTION_CENTER' }),
    getUserProfile: async (id) => ({ id, name: 'Dairy A', accountType: 'COLLECTION_CENTER', nationalId: null, accountNumber: null, phone: null }),
    getTotalFarmers: async () => 1,
    getPeriodTotals: async () => ({ totalMorning: 85, totalEvening: 0, totalVolume: 85, totalAmount: 34000 }),
    getTodayTotals: async () => ({ todayMorning: 0, todayEvening: 0, todayTotal: 0, todayAmount: 0 }),
    getTotalDeductions: async () => 1500,
    getFarmerTotals: async () => [{
      farmerId: 1,
      farmerName: 'Aline',
      totalVolume: 85,
      grossAmount: 34000,
      totalTransport: 2500,
      totalDeductions: 1500,
      otherDeductions: 1500,
      netAmount: 30000,
    }],
  };

  const summary = await Reports.getSummary({
    ownerUserId: 77,
    query: { startDate: '2026-06-01', endDate: '2026-06-30' },
    repository: dairyRepository,
  });

  assert.equal(summary.totalTransport, 0);
  assert.equal(summary.totalTransportFeesMonth, 0);
  assert.equal(summary.netAmount, 32500);
  assert.equal(summary.collectorPayable, null);
  assert.equal(summary.farmerPayments.length, 1);
  assert.equal(summary.farmerPayments[0].totalTransport, 0);
  assert.equal(summary.farmerPayments[0].totalDeductions, 1500);

  assert.equal(summary.farmerPayments[0].netAmount, 32500);
  assert.equal(summary.ownerSettlementRow.name, 'Dairy A');
  assert.equal(summary.ownerSettlementRow.totalVolume, 85);
  assert.equal(summary.ownerSettlementRow.grossAmount, 34000);
  assert.equal(summary.ownerSettlementRow.totalTransport, 0);
  assert.equal(summary.ownerSettlementRow.totalDeductions, 1500);
  assert.equal(summary.ownerSettlementRow.netAmount, 32500);
});

test('collector owner settlement uses Owner Ifishi litres and excludes farmers with no valid supply', async () => {
  const repository = {
    ...reportRepository(),
    getUserProfile: async () => ({ id: 42, name: 'Collector A', accountType: 'COLLECTOR', nationalId: null, accountNumber: null, phone: null }),
    getOwnerIfishiHistory: async () => [
      { date: '2026-06-01', validVolumeLiters: 30, pricePerLiter: 400, grossAmount: 12000, assignedFarmerLiters: 15, status: 'valid' },
      { date: '2026-06-02', validVolumeLiters: 0, pricePerLiter: 400, grossAmount: 0, assignedFarmerLiters: 0, status: 'valid' },
    ],
    getFarmerTotals: async () => [
      { farmerId: 1, farmerName: 'Aline', totalVolume: 0, grossAmount: 0, totalTransport: 0, totalDeductions: 0, otherDeductions: 0, netAmount: 0 },
      { farmerId: 2, farmerName: 'Belo', totalVolume: 15, grossAmount: 6000, totalTransport: 200, totalDeductions: 500, otherDeductions: 500, netAmount: 5300 },
    ],
    getTotalDeductions: async () => 500,
    getPeriodTotals: async () => ({ totalMorning: 15, totalEvening: 0, totalVolume: 15, totalAmount: 6000 }),
    getTodayTotals: async () => ({ todayMorning: 0, todayEvening: 0, todayTotal: 0, todayAmount: 0 }),
    getCollectorEntries: async () => [],
    getFarmerValidLitersByDate: async () => new Map([['2026-06-02', 15]]),
    getFarmerValidTotalsByDate: async () => new Map([['2026-06-02', { validLiters: 15, originalLiters: 15, lostLiters: 0 }]]),
  };

  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { startDate: '2026-06-01', endDate: '2026-06-30' },
    repository,
  });

  assert.equal(summary.farmerPayments.length, 1);
  assert.equal(summary.farmerPayments[0].farmerName, 'Belo');
  assert.equal(summary.ownerGeneratedVolume, 30);
  assert.equal(summary.ownerGeneratedGross, 12000);
  assert.equal(summary.ownerSettlementRow.totalVolume, 30);
  assert.equal(summary.ownerSettlementRow.grossAmount, 12000);
  assert.equal(summary.ownerSettlementRow.totalDeductions, 6000);
  assert.equal(summary.ownerSettlementRow.otherDeductions, 500);
  assert.equal(summary.ownerSettlementRow.netAmount, 6700);
  assert.equal(summary.collectorFarmerTransport, 200);
});

test('invalid report ranges and filters are rejected before repository reads', async () => {
  const repository = { getTotalFarmers: async () => { throw new Error('should not query'); } };
  await assert.rejects(() => Reports.getSummary({ ownerUserId: 42, query: { startDate: '2026-06-01' }, repository }), /Both startDate and endDate/i);
  await assert.rejects(() => Reports.getSummary({ ownerUserId: 42, query: { startDate: '2026-02-30', endDate: '2026-03-01' }, repository }), /Invalid startDate/i);
});

test('farmer totals SQL parameterizes all owner, period, farmer, and center filters', () => {
  const query = ReportRepository.buildFarmerTotalsQuery({
    ownerUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-30',
    centerFilter: 'North Site',
    farmerId: 7,
  });
  assert.match(query.text, /f\.owner_user_id = \$1/);
  assert.match(query.text, /mr\.owner_user_id = f\.owner_user_id/);
  assert.match(query.text, /d\.owner_user_id = f\.owner_user_id/);
  assert.match(query.text, /mr\.date BETWEEN \$2 AND \$3/);
  assert.match(query.text, /f\.id = \$4/);
  assert.match(query.text, /LOWER\(BTRIM\(\$5\)\)/);
  assert.match(query.text, /prices\.effective_date <= mr\.date/);
  assert.deepEqual(query.values, [42, '2026-06-01', '2026-06-30', 7, 'North Site']);
});

test('farmer totals SQL can additionally scope assigned collectors', () => {
  const query = ReportRepository.buildFarmerTotalsQuery({
    ownerUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-30',
    collectorUserId: 99,
  });
  assert.match(query.text, /f\.collector_user_id = \$4/);
  assert.deepEqual(query.values, [42, '2026-06-01', '2026-06-30', 99]);
});

test('Dairy farmer and loss SQL are owner- and center-scoped without Collector assignments', () => {
  const farmerQuery = ReportRepository.buildFarmerTotalsQuery({
    ownerUserId: 77,
    rangeStart: '2026-10-01',
    rangeEnd: '2026-10-15',
    centerFilter: 'latina',
  });
  const lossQuery = ReportRepository.buildMilkLossRecordsQuery({
    ownerUserId: 77,
    rangeStart: '2026-10-01',
    rangeEnd: '2026-10-15',
    centerFilter: 'latina',
  });

  for (const query of [farmerQuery, lossQuery]) {
    assert.match(query.text, /f\.owner_user_id = \$1/);
    assert.match(query.text, /LOWER\(BTRIM\(\$\d+\)\)/);
    assert.deepEqual(query.values, [77, '2026-10-01', '2026-10-15', 'latina']);
  }
  assert.doesNotMatch(farmerQuery.text, /JOIN collector_assignments|collector_assignments ca/);
  assert.doesNotMatch(lossQuery.text, /collector_assignments|collector_user_id/);
  // Dairy rows still expose the current collector attribution so the MCC PDF can
  // group only eligible farmers per collector without joining every assignment.
  assert.match(farmerQuery.text, /f\.collector_user_id AS "collectorUserId"/);
});

test('Collector farmer transport uses the rate snapshot stored on each milk record', () => {
  const query = ReportRepository.buildFarmerTotalsQuery({ ownerUserId: 42, rangeStart: '2026-06-01', rangeEnd: '2026-06-15' });
  assert.match(query.text, /SUM\(COALESCE\(mr\.valid_volume_liters, mr\.volume_liters, 0\) \* COALESCE\(mr\.transport_rate_per_liter, 0\)\)/);
  assert.match(query.text, /transport_incomplete_count/);
  assert.doesNotMatch(query.text, /COALESCE\(c\.transport_rate_per_liter, 0\)/);
  assert.match(query.text, /c\.owner_user_id = f\.owner_user_id/);
  assert.match(query.text, /prices\.effective_date <= mr\.date/);
  assert.match(query.text, /COALESCE\(mr\.status, 'valid'\) <> 'cancelled'/);

  const legacyRow = ReportRepository.mapFarmerRow({
    farmerId: 7,
    farmerName: 'Legacy Farmer',
    totalVolume: 30,
    grossAmount: 12000,
    totalTransport: 0,
    transportIncompleteCount: 1,
    totalDeductions: 500,
  });
  assert.equal(legacyRow.transportIsComplete, false);
  assert.equal(legacyRow.totalTransport, null);
  assert.equal(legacyRow.netAmount, null);
});

test('active deduction queries whitelist manual types while automatic Ejoheza is calculated from eligible litres', () => {
  const farmerQuery = ReportRepository.buildFarmerTotalsQuery({
    ownerUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
  });
  const deductionQuery = ReportRepository.buildTotalDeductionsQuery({
    ownerUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
  });

  assert.match(farmerQuery.text, /ejoheza_eligible_volume/);
  assert.match(farmerQuery.text, /SUM\(d\.amount\)/);
  assert.match(deductionQuery.text, /LOWER\(BTRIM\(d\.type\)\) IN \('other', 'advance', 'umwenda', 'igipande'\)/);
  assert.doesNotMatch(deductionQuery.text, /ejoheza/i);
});

test('active farmer totals combine supported manual deductions with automatic Ejoheza', () => {
  const farmer = ReportRepository.mapFarmerRow({
    farmerId: 7,
    farmerName: 'Aline',
    totalVolume: 20,
    ejohezaEligibleVolume: 20,
    originalVolume: 22,
    lostVolume: 2,
    grossAmount: 8000,
    pricedVolumeAmount: 8000,
    totalTransport: 500,
    totalDeductions: 1300,
    totalOther: 1000,
    totalAdvance: 0,
    totalUmwenda: 0,
    totalIgipande: 300,
  });
  assert.equal(farmer.totalDeductions, 2300);
  assert.equal(farmer.igipandeDeductions, 300);
  assert.equal(farmer.ejohezaDeductions, 1000);
  assert.equal(farmer.ifishiTotalDeductions, 2300);
  assert.equal(farmer.netAmount, 5200);
  assert.equal(farmer.ifishiNetAmount, 5200);
  assert.equal(farmer.originalVolume, 22);
  assert.equal(farmer.lostVolume, 2);
});

test('100 eligible litres calculate 5,000 RWF separately for farmers and Collectors', async () => {
  const farmer = ReportRepository.mapFarmerRow({
    farmerId: 7,
    farmerName: 'Aline',
    totalVolume: 100,
    ejohezaEligibleVolume: 100,
    grossAmount: 40000,
    pricedVolumeAmount: 40000,
    totalDeductions: 0,
    totalTransport: 0,
    transportIncompleteCount: 0,
    unpricedValidCount: 0,
  });
  const collectorFor = async (liters) => Reports.calculateCollectorBalanceSheet({
    collectorUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
    farmerTotals: [],
    repository: {
      getCollectorEntries: async () => [{
        date: '2026-06-01',
        volumeLiters: liters,
        effectiveVolumeLiters: liters,
        pricePerLiter: 400,
        status: 'valid',
      }],
      getFarmerValidLitersByDate: async () => new Map(),
    },
  });

  const collector100 = await collectorFor(100);
  const collector75 = await collectorFor(75);
  assert.equal(farmer.ejohezaDeductions, 5000);
  assert.equal(collector100.collectorEjohezaAmount, 5000);
  assert.equal(collector75.collectorEjohezaAmount, 3750);
});

test('zero eligible farmer and Collector litres produce zero Ejoheza', async () => {
  const farmer = ReportRepository.mapFarmerRow({
    farmerId: 7,
    farmerName: 'Aline',
    totalVolume: 0,
    ejohezaEligibleVolume: 0,
    grossAmount: 0,
    pricedVolumeAmount: 0,
    totalDeductions: 0,
    totalTransport: 0,
    transportIncompleteCount: 0,
    unpricedValidCount: 0,
  });
  const collector = await Reports.calculateCollectorBalanceSheet({
    collectorUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
    farmerTotals: [],
    repository: {
      getCollectorEntries: async () => [],
      getFarmerValidLitersByDate: async () => new Map(),
    },
  });

  assert.equal(farmer.ejohezaDeductions, 0);
  assert.equal(collector.collectorEjohezaAmount, 0);
});

test('15-day and monthly summaries total farmer and Collector Ejoheza independently', async () => {
  const farmer = ReportRepository.mapFarmerRow({
    farmerId: 7,
    farmerName: 'Aline',
    totalVolume: 100,
    ejohezaEligibleVolume: 100,
    grossAmount: 40000,
    pricedVolumeAmount: 40000,
    totalDeductions: 0,
    totalTransport: 0,
    transportIncompleteCount: 0,
    unpricedValidCount: 0,
  });
  const repository = reportRepository({
    entries: [{
      date: '2026-06-05',
      volumeLiters: 100,
      effectiveVolumeLiters: 100,
      pricePerLiter: 400,
      status: 'valid',
    }],
    getTotalDeductions: async () => 0,
    getFarmerTotals: async () => [farmer],
    getFarmerValidLitersByDate: async () => new Map([['2026-06-05', 100]]),
    getPeriodTotals: async () => ({ totalVolume: 100, totalAmount: 40000 }),
  });
  const getSummary = (query) => Reports.getSummary({
    ownerUserId: 42,
    query,
    repository,
  });
  const halfMonth = await getSummary({ periodType: 'first-half', month: 6, year: 2026 });
  const monthly = await getSummary({ periodType: 'monthly', month: 6, year: 2026 });

  for (const summary of [halfMonth, monthly]) {
    assert.equal(summary.totalFarmerEjoheza, 5000);
    assert.equal(summary.totalCollectorEjoheza, 5000);
    assert.equal(summary.totalEjoheza, 10000);
  }
  assert.deepEqual([halfMonth.rangeStart, halfMonth.rangeEnd], ['2026-06-01', '2026-06-15']);
  assert.deepEqual([monthly.rangeStart, monthly.rangeEnd], ['2026-06-01', '2026-06-30']);
});

test('approved farmer settlement history is not silently recalculated as new Ejoheza', async () => {
  let queryText = '';
  let queryValues = [];
  const [farmer] = await ReportRepository.getFarmerTotals({
    ownerUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
    ejohezaAccountingHistory: [{
      history_type: 'settlement',
      period_start: '2026-06-01',
      period_end: '2026-06-15',
      collector_user_id: 42,
      farmer_id: 7,
      details: {},
    }],
    runQuery: async (text, values) => {
      queryText = text;
      queryValues = values;
      return {
        rows: [{
          farmerId: 7,
          farmerName: 'Aline',
          totalVolume: 100,
          ejohezaEligibleVolume: 0,
          grossAmount: 40000,
          pricedVolumeAmount: 40000,
          totalDeductions: 0,
          totalTransport: 0,
          transportIncompleteCount: 0,
          unpricedValidCount: 0,
        }],
      };
    },
  });

  assert.match(queryText, /NOT \(\(mr\.date BETWEEN/);
  assert.deepEqual(queryValues, [42, '2026-06-01', '2026-06-15', '2026-06-01', '2026-06-15', 42, 7]);
  assert.equal(farmer.ejohezaDeductions, null);
  assert.equal(farmer.historicalEjohezaReviewAmount, 5000);
  assert.equal(farmer.ejohezaCalculationStatus, 'HISTORICAL_REVIEW_REQUIRED');
  assert.equal(farmer.totalDeductions, 0);
});

test('monthly summary applies automatic Ejoheza without adding unsupported manual categories', async () => {
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { startDate: '2026-10-01', endDate: '2026-10-15', farmerId: 7 },
    repository: {
      ...reportRepository(),
      getUserProfile: async (id) => ({ id, name: 'Collector A', accountType: 'COLLECTOR' }),
      getFarmerTotals: async () => [{
        farmerId: 7,
        farmerName: 'Aline',
        totalVolume: 20,
        ejohezaEligibleVolume: 20,
        grossAmount: 8000,
        totalTransport: 500,
        totalDeductions: 2000,
        manualDeductions: 1000,
        ejohezaDeductions: 1000,
        ejohezaEligibleLiters: 20,
        ejohezaCalculationStatus: 'CALCULATED',
        otherDeductions: 1000,
        netAmount: 5500,
        ifishiTotalDeductions: 2000,
        ifishiNetAmount: 5500,
      }],
      getMilkLossRecords: async () => [],
    },
  });
  assert.equal(summary.totalFarmerEjoheza, 1000);
  assert.equal(summary.farmerPayments[0].ejohezaDeductions, 1000);
  assert.equal(summary.farmerPayments[0].manualDeductions, 1000);
  assert.equal(summary.farmerPayments[0].ifishiTotalDeductions, 2000);
  assert.equal(summary.farmerPayments[0].ifishiNetAmount, 5500);
});

test('Collector owner payout deducts own Ejoheza separately and excludes farmer Ejoheza from other deductions', async () => {
  const farmer = {
    farmerId: 7,
    farmerName: 'Aline',
    accountNumber: 'RW-001',
    collectorUserId: 42,
    totalVolume: 50,
    grossAmount: 20000,
    totalTransport: 500,
    totalDeductions: 3500,
    otherDeductions: 1000,
    ejohezaDeductions: 2500,
    netAmount: 16000,
    transportIsComplete: true,
    milkValueComplete: true,
  };
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { startDate: '2026-10-01', endDate: '2026-10-15', periodType: 'first-half' },
    repository: reportRepository({
      getUserProfile: async (id) => ({ id, name: 'Collector A', accountType: 'COLLECTOR' }),
      getFarmerTotals: async () => [farmer],
      getCollectorEntries: async () => [{ date: '2026-10-01', volumeLiters: 100, effectiveVolumeLiters: 100, pricePerLiter: 400, status: 'valid' }],
      getFarmerValidLitersByDate: async () => new Map([['2026-10-01', 50]]),
      getOwnerIfishiHistory: async () => [{ validVolumeLiters: 100, pricePerLiter: 400, grossAmount: 40000 }],
    }),
  });

  assert.equal(summary.totalFarmerEjoheza, 2500);
  assert.equal(summary.totalCollectorEjoheza, 5000);
  assert.equal(summary.totalEjoheza, 7500);
  assert.equal(summary.totalDeductionsMonth, 8500);
  assert.equal(summary.totalOther, 1000);
  assert.equal(summary.collectorFarmerDeductions, 3500);
  assert.equal(summary.collectorFarmerOtherDeductions, 1000);
  assert.equal(summary.farmerDeductions, 1000);
  assert.equal(summary.farmerOtherDeductions, 1000);
  assert.equal(summary.nyirayoDeductionsAmount, 1000);
  assert.equal(summary.nyirayoOperationalMargin, 16500);
  assert.equal(summary.nyirayoTotalAfterOperations, 16500);
  assert.equal(summary.collectorPayable, 15500);
  assert.equal(summary.collectorPayableFromBreakdown, 15500);
  assert.equal(summary.ownerSettlementRow.otherDeductions, 1000);
  assert.equal(summary.ownerSettlementRow.ejohezaDeductions, 5000);
  assert.equal(summary.ownerSettlementRow.netAmount, 16500);
});

test('Collection Center reports farmer Ejoheza under Collector totals without charging the center itself', async () => {
  const farmer = {
    farmerId: 7,
    farmerName: 'Aline',
    collectorUserId: 99,
    totalVolume: 50,
    grossAmount: 20000,
    totalTransport: 0,
    totalDeductions: 3500,
    otherDeductions: 1000,
    ejohezaDeductions: 2500,
    netAmount: 16500,
    milkValueComplete: true,
  };
  const summary = await Reports.getSummary({
    ownerUserId: 77,
    query: { startDate: '2026-10-01', endDate: '2026-10-15', periodType: 'first-half' },
    repository: reportRepository({
      accountType: 'COLLECTION_CENTER',
      getUserProfile: async (id) => ({ id, name: 'Center A', accountType: 'COLLECTION_CENTER' }),
      getFarmerTotals: async () => [farmer],
      getPeriodTotals: async () => ({ totalMorning: 50, totalEvening: 0, totalVolume: 50, totalAmount: 20000 }),
      getTotalDeductions: async () => 3500,
      getDairyCollectorTotals: async () => [{
        collectorUserId: 99,
        collectorName: 'Collector A',
        totalVolume: 50,
        grossAmount: 20000,
      }],
    }),
  });

  assert.equal(summary.totalFarmerEjoheza, 2500);
  assert.equal(summary.totalCollectorEjoheza, 0);
  assert.equal(summary.totalEjoheza, 2500);
  assert.equal(summary.totalOther, 1000);
  assert.equal(summary.totalDeductionsMonth, 3500);
  assert.equal(summary.netRevenueMonth, 16500);
  assert.equal(summary.collectorSettlementRows[0].ejohezaDeductions, 2500);
  assert.equal(summary.collectorSettlementRows[0].otherDeductions, 1000);
  assert.equal(summary.ownerSettlementRow.otherDeductions, 0);
  assert.equal(summary.ownerSettlementRow.ejohezaDeductions, undefined);
});

test('milk loss query remains date-, farmer-, collector-, and owner-scoped', () => {
  const losses = ReportRepository.buildMilkLossRecordsQuery({
    ownerUserId: 42,
    rangeStart: '2026-10-01',
    rangeEnd: '2026-10-15',
    farmerId: 7,
    collectorUserId: 99,
  });
  assert.match(losses.text, /mr\.owner_user_id = \$1/);
  assert.match(losses.text, /mr\.date BETWEEN \$2 AND \$3/);
  assert.match(losses.text, /status, 'valid'\) = 'cancelled'/);
  assert.match(losses.text, /f\.id = \$4/);
  assert.match(losses.text, /f\.collector_user_id = \$5/);
  assert.deepEqual(losses.values, [42, '2026-10-01', '2026-10-15', 7, 99]);
});

test('cancelled Collector milk remains in report history but contributes no valid volume or value', async () => {
  const cancelledEntry = { date: '2026-06-10', volumeLiters: 80, effectiveVolumeLiters: 0, farmerLostLiters: 0, pricePerLiter: 400, status: 'cancelled', voidReason: 'Contaminated' };
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { startDate: '2026-06-01', endDate: '2026-06-15' },
    repository: {
      ...reportRepository({ entries: [cancelledEntry] }),
      getFarmerTotals: async () => [],
      getFarmerValidLitersByDate: async () => new Map(),
      getPeriodTotals: async () => ({ totalVolume: 0, totalAmount: 0 }),
      getTotalDeductions: async () => 0,
    },
  });
  assert.equal(summary.collectorOriginalVolume, 80);
  assert.equal(summary.collectorLostVolume, 80);
  assert.equal(summary.collectorEffectiveVolume, 0);
  assert.equal(summary.collectorGross, 0);
  assert.equal(summary.collectorEntries[0].status, 'cancelled');
});

test('monthly report carries calculated Ejoheza and retains owner-scoped void/loss history', async () => {
  const calls = [];
  const lossRecord = { id: 88, farmerId: 7, farmerName: 'Aline', date: '2026-10-04', status: 'adjusted', originalVolume: 20, validVolume: 18, lostVolume: 2, reason: 'Spillage', adjustedBy: 42, adjustedAt: '2026-10-04T09:00:00Z' };
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { startDate: '2026-10-01', endDate: '2026-10-15', farmerId: 7 },
    repository: {
      ...reportRepository(),
      getUserProfile: async (id) => ({ id, name: 'Collector A', accountType: 'COLLECTOR' }),
      getFarmerTotals: async () => [{
        ...farmerRows[0],
        farmerId: 7,
        totalDeductions: 6050,
        manualDeductions: 1800,
        ejohezaDeductions: 4250,
        ejohezaEligibleLiters: 85,
        historicalEjohezaReviewAmount: 0,
      }],
      getMilkLossRecords: async (filters) => { calls.push(['losses', filters]); return [lossRecord]; },
    },
  });
  assert.equal(summary.totalFarmerEjoheza, 4250);
  assert.equal(summary.farmerPayments[0].ejohezaDeductions, 4250);
  assert.equal(summary.farmerPayments[0].ifishiNetAmount, 25450);
  assert.deepEqual(summary.milkLossRecords, [lossRecord]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'losses');
  assert.equal(calls[0][1].ownerUserId, 42);
});

test('Collector payable reconciles surplus, farmer deductions, and configured transport exactly once', async () => {
  const sheet = await Reports.calculateCollectorBalanceSheet({
    collectorUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
    farmerTotals: [
      { totalVolume: 50, grossAmount: 20000, totalDeductions: 1000, totalTransport: 1500, netAmount: 17500 },
      { totalVolume: 35, grossAmount: 14000, totalDeductions: 500, totalTransport: 1000, netAmount: 12500 },
    ],
    repository: {
      getCollectorEntries: async () => [{ date: '2026-06-01', volumeLiters: 90, effectiveVolumeLiters: 90, pricePerLiter: 400, status: 'valid' }],
      getFarmerValidLitersByDate: async () => new Map([['2026-06-01', 85]]),
    },
  });

  assert.equal(sheet.collectorEffectiveLiters, 90);
  assert.equal(sheet.collectorFarmersValidLiters, 85);
  assert.equal(sheet.collectorSurplusLiters, 5);
  assert.equal(sheet.collectorGross, 36000);
  assert.equal(sheet.collectorTotalFarmersPayable, 30000);
  assert.equal(sheet.collectorFarmerMilkValue, 34000);
  assert.equal(sheet.collectorSurplusAmount, 2000);
  assert.equal(sheet.collectorFarmerDeductions, 1500);
  assert.equal(sheet.collectorFarmerTransport, 2500);
  assert.equal(sheet.collectorEjohezaAmount, 4500);
  assert.equal(sheet.collectorPayable, 0);
  assert.equal(sheet.collectorPayableFromBreakdown, 0);
  assert.equal(sheet.isReconciled, true);
});

test('Collector settlement routes expose the negative farmer-net shortfall separately from positive payment instructions', async () => {
  const rows = [
    { farmerId: 1, farmerName: 'Bank positive', accountNumber: '12345678', totalVolume: 1502.275, grossAmount: 600910, totalDeductions: 0, totalTransport: 0 },
    { farmerId: 2, farmerName: 'Bank shortfall', accountNumber: '87654321', totalVolume: 1206.225, grossAmount: 482490, totalDeductions: 686140, totalTransport: 81255 },
    { farmerId: 3, farmerName: 'Owner route positive', accountNumber: null, totalVolume: 1081.595, grossAmount: 432638, totalDeductions: 0, totalTransport: 0 },
    { farmerId: 4, farmerName: 'Owner route shortfall', accountNumber: null, totalVolume: 1956.905, grossAmount: 782762, totalDeductions: 1116962, totalTransport: 91155 },
  ];
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { month: 10, year: 2026, periodType: 'second-half' },
    repository: reportRepository({
      getFarmerTotals: async () => rows,
      getCollectorEntries: async () => [{ date: '2026-10-16', volumeLiters: 5305, effectiveVolumeLiters: 5305, pricePerLiter: 400, status: 'valid' }],
      getFarmerValidLitersByDate: async () => new Map([['2026-10-16', 5747]]),
    }),
    settlementRepository: { getPeriodFinancials: async () => ({ settlements: [], repayments: [], debts: [] }) },
  });
  const accounting = summary.settlementAccounting;
  assert.equal(summary.ownerGeneratedVolume, 5305);
  assert.equal(summary.ownerGeneratedGross, 2122000);
  assert.equal(summary.collectorFarmersValidLiters, 5747);
  assert.equal(summary.collectorFarmerMilkValue, 2298800);
  assert.equal(summary.collectorFarmerTransport, 172410);
  assert.equal(summary.collectorFarmerDeductions, 1803102);
  assert.equal(accounting.signedFarmerNetBalance, 323288);
  assert.equal(accounting.expectedFarmerPayable, 1033548);
  assert.equal(accounting.negativeFarmerNetBalance, 710260);
  assert.equal(accounting.negativeFarmerCount, 2);
  assert.equal(accounting.accountRoutedPayable, 600910);
  assert.equal(accounting.ownerListRoutedPayable, 432638);
  assert.equal(summary.nyirayoOperationalMargin, 1533462);
  assert.equal(summary.totalCollectorEjoheza, 265250);
  assert.equal(summary.nyirayoTotalAfterOperations, 1966100);
  assert.equal(accounting.accountRoutedPayable + accounting.ownerListRoutedPayable, accounting.expectedFarmerPayable);
  assert.equal(accounting.expectedFarmerPayable - accounting.negativeFarmerNetBalance, accounting.signedFarmerNetBalance);
  assert.equal(accounting.accountRoutedPayable + accounting.ownerListRoutedPayable - accounting.signedFarmerNetBalance, 710260);
  assert.equal(summary.ownerGeneratedGross - summary.nyirayoTotalAfterOperations - accounting.accountRoutedPayable, -445010);
});

test('Collector owner total never substitutes assigned farmer milk when no owner entry exists', async () => {
  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { startDate: '2026-06-01', endDate: '2026-06-15' },
    repository: {
      ...reportRepository({ entries: [] }),
      getPeriodTotals: async () => ({ totalVolume: 85, totalAmount: 34000 }),
      getFarmerTotals: async () => [{ ...farmerRows[0], totalVolume: 85, originalVolume: 90, lostVolume: 5, grossAmount: 34000, totalTransport: 2500, totalDeductions: 1500, netAmount: 30000 }],
      getFarmerValidLitersByDate: async () => new Map([['2026-06-01', 85]]),
    },
  });

  assert.equal(summary.ownerGeneratedVolume, 0);
  assert.equal(summary.ownerGeneratedGross, 0);
  assert.equal(summary.collectorFarmersValidLiters, 85);
  assert.equal(summary.collectorSurplusLiters, 0);
  assert.equal(summary.collectorPayable, -31500);
  assert.equal(summary.collectorIsReconciled, true);
});

test('zero and owner-only/surplus-only Collector periods reconcile without farmer double counting', async () => {
  const empty = await Reports.calculateCollectorBalanceSheet({
    collectorUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
    farmerTotals: [],
    repository: {
      getCollectorEntries: async () => [],
      getFarmerValidLitersByDate: async () => new Map(),
    },
  });
  const ownerOnly = await Reports.calculateCollectorBalanceSheet({
    collectorUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
    farmerTotals: [],
    repository: {
      getCollectorEntries: async () => [{ date: '2026-06-02', volumeLiters: 20, effectiveVolumeLiters: 20, pricePerLiter: 400, status: 'valid' }],
      getFarmerValidLitersByDate: async () => new Map(),
    },
  });

  assert.equal(empty.collectorEffectiveLiters, 0);
  assert.equal(empty.collectorGross, 0);
  assert.equal(empty.collectorPayable, 0);
  assert.equal(empty.isReconciled, true);
  assert.equal(ownerOnly.collectorEffectiveLiters, 20);
  assert.equal(ownerOnly.collectorFarmersValidLiters, 0);
  assert.equal(ownerOnly.collectorSurplusLiters, 20);
  assert.equal(ownerOnly.collectorSurplusAmount, 8000);
  assert.equal(ownerOnly.collectorEjohezaAmount, 1000);
  assert.equal(ownerOnly.collectorPayable, 7000);
  assert.equal(ownerOnly.isReconciled, true);
});

test('Collector reconciliation preserves different applicable owner and farmer historical prices', async () => {
  const sheet = await Reports.calculateCollectorBalanceSheet({
    collectorUserId: 42,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
    farmerTotals: [{ totalVolume: 85, grossAmount: 34000, totalDeductions: 1500, totalTransport: 2500, netAmount: 30000 }],
    repository: {
      getCollectorEntries: async () => [{ date: '2026-06-01', volumeLiters: 90, effectiveVolumeLiters: 90, pricePerLiter: 370, status: 'valid' }],
      getFarmerValidLitersByDate: async () => new Map([['2026-06-01', 85]]),
    },
  });

  assert.equal(sheet.collectorGross, 33300);
  assert.equal(sheet.collectorSurplusAmount, -700);
  assert.equal(sheet.collectorEjohezaAmount, 4500);
  assert.equal(sheet.collectorPayable, -2700);
  assert.equal(sheet.settlementTotal, 33300);
  assert.equal(sheet.isReconciled, true);
});

test('Collector owner milk remains unchanged by assigned-Dairy farmer losses', async () => {
  const sheet = await Reports.calculateCollectorBalanceSheet({
    collectorUserId: 99,
    farmerOwnerUserId: 42,
    farmerCollectorUserId: 99,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
    farmerTotals: [{ totalVolume: 95, originalVolume: 100, lostVolume: 5, grossAmount: 38000, totalDeductions: 0, totalTransport: 0, netAmount: 38000 }],
    repository: {
      getCollectorEntries: async () => [{ date: '2026-06-01', volumeLiters: 100, validVolumeLiters: 100, effectiveVolumeLiters: 100, pricePerLiter: 400, status: 'valid' }],
      getFarmerValidLitersByDate: async () => new Map([['2026-06-01', 95]]),
      getFarmerValidTotalsByDate: async () => new Map([['2026-06-01', { validLiters: 95, originalLiters: 100, lostLiters: 5, grossAmount: 38000 }]]),
    },
  });

  assert.equal(sheet.collectorOriginalLiters, 100);
  assert.equal(sheet.collectorLostLiters, 5);
  assert.equal(sheet.collectorEffectiveLiters, 100);
  assert.equal(sheet.collectorGross, 40000);
  assert.equal(sheet.collectorSurplusLiters, 5);
  assert.equal(sheet.collectorSurplusAmount, 2000);
  assert.equal(sheet.isReconciled, true);
});

test('Dairy selected-center report uses owned Abacunda totals and deductions without Collector aggregates', async () => {
  let collectorQueryCalled = false;
  const summary = await Reports.getSummary({
    ownerUserId: 77,
    query: { startDate: '2026-06-01', endDate: '2026-06-15', collectionCenter: 'North Site' },
    repository: {
      ...reportRepository({ accountType: 'COLLECTION_CENTER', links: [], allowed: [], profiles: [] }),
      getUserProfile: async (id) => ({ id, name: 'Dairy A', accountType: 'COLLECTION_CENTER' }),
      getPeriodTotals: async () => ({ totalVolume: 85, totalAmount: 34000 }),
      getFarmerTotals: async () => [{ ...farmerRows[0], totalVolume: 85, grossAmount: 34000, totalDeductions: 9900, totalTransport: 8000 }],

      getDairyCollectorTotals: async () => { collectorQueryCalled = true; return []; },
    },
  });



  assert.equal(summary.totalVolume, 85);
  assert.equal(collectorQueryCalled, false);
  assert.equal(summary.totalDeductionsMonth, 9900);
  assert.equal(summary.totalTransport, 0);
  assert.equal(summary.totalTransportFeesMonth, 0);
  assert.equal(summary.netRevenueMonth, 24100);
  assert.equal(summary.farmerPayments.length, 1);
  assert.equal(summary.farmerPayments[0].totalTransport, 0);
  assert.equal(summary.farmerPayments[0].totalDeductions, 9900);
  assert.equal(summary.farmerPayments[0].netAmount, 24100);
  assert.deepEqual(summary.collectorSettlementRows, []);
  assert.equal(summary.ownerSettlementRow.totalDeductions, 9900);
  assert.equal(summary.ownerSettlementRow.netAmount, 24100);
});

test('Dairy accounting rejects browser-supplied farmer filters instead of exposing farmer settlement scope', async () => {
  let dataQueryCalled = false;
  await assert.rejects(() => Reports.getSummary({
    ownerUserId: 77,
    query: { periodType: 'first-half', month: 6, year: 2026, farmerId: 9 },
    repository: {
      getUserProfile: async (id) => ({ id, accountType: 'COLLECTION_CENTER' }),
      getTotalFarmers: async () => { dataQueryCalled = true; return 0; },
    },
  }), /farmer filters are not available/i);
  assert.equal(dataQueryCalled, false);
});

test('historical half-month boundaries ignore today and support leap-month end dates', () => {
  const today = new Date(2030, 0, 1);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'first-half', month: 2, year: 2024, now: today }), ['2024-02-01', '2024-02-15']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'second-half', month: 2, year: 2024, now: today }), ['2024-02-16', '2024-02-29']);
  assert.deepEqual(Reports.getPeriodRange({ periodType: 'second-half', month: 6, year: 2025, now: today }), ['2025-06-16', '2025-06-30']);
});

test('active report exposes Ejoheza separately and keeps manual deduction SQL restricted to supported categories', async () => {
  const summary = await Reports.getSummary({ ownerUserId: 42, query: { startDate: '2026-06-01', endDate: '2026-06-15' }, repository: reportRepository() });
  const farmerQuery = ReportRepository.buildFarmerTotalsQuery({ ownerUserId: 42, rangeStart: '2026-06-01', rangeEnd: '2026-06-15' });
  const deductionsQuery = ReportRepository.buildTotalDeductionsQuery({ ownerUserId: 42, rangeStart: '2026-06-01', rangeEnd: '2026-06-15' });

  assert.equal(summary.totalFarmerEjoheza, 0);
  assert.equal(summary.farmerPayments[0].ejohezaDeductions, null);
  assert.equal(summary.farmerPayments[0].historicalEjohezaReviewAmount, 4250);
  assert.match(farmerQuery.text, /ejoheza_eligible_volume/);
  assert.doesNotMatch(deductionsQuery.text, /ejoheza/i);
  assert.match(deductionsQuery.text, /LOWER\(BTRIM\(d\.type\)\) IN \('other', 'advance', 'umwenda', 'igipande'\)/);
});

test('Dairy collector SQL is owner-, assignment-history-, eligibility-, period-, and selected-center-scoped with no Collector-only charges', () => {
  const query = ReportRepository.buildDairyCollectorTotalsQuery({
    ownerUserId: 77,
    rangeStart: '2026-06-16',
    rangeEnd: '2026-06-30',
    centerFilter: 'north site',
  });

  assert.deepEqual(query.values, [77, '2026-06-16', '2026-06-30', 'north site']);
  assert.match(query.text, /ca\.dairy_user_id = \$1/);
  assert.match(query.text, /ca\.revoked_at IS NULL/);
  assert.match(query.text, /ca\.created_at AT TIME ZONE 'Africa\/Kigali'\)::date <= \$3::date/);
  assert.match(query.text, /ca\.revoked_at AT TIME ZONE 'Africa\/Kigali'\)::date >= \$2::date/);
  assert.match(query.text, /f\.owner_user_id = ca\.dairy_user_id/);
  assert.match(query.text, /u\.id = ca\.collector_user_id AND u\.account_type = 'COLLECTOR'/);
  assert.match(query.text, /mr\.date BETWEEN \$2 AND \$3/);
  assert.match(query.text, /LOWER\(BTRIM\(\$4\)\)/);
  assert.match(query.text, /COALESCE\(mr\.status, 'valid'\) = 'cancelled'/);
  assert.match(query.text, /HAVING COALESCE\(SUM/);
  assert.match(query.text, /prices\.effective_date <= mr\.date/);
  assert.match(query.text, /unpricedMilkCount/);
  assert.match(query.text, /COALESCE\(NULLIF\(mr\.price_per_liter, 0\), ccp\.price_per_liter, NULLIF\(cc\.price_per_liter, 0\), 400\)/);
  assert.doesNotMatch(query.text, /transport|deductions|ejoheza/i);
});

test('Dairy collector settlement stays unknown when historical prices are missing', async () => {
  const dairyQuery = ReportRepository.buildDairyCollectorTotalsQuery({ ownerUserId: 77, rangeStart: '2026-06-01', rangeEnd: '2026-06-15' });
  assert.match(dairyQuery.text, /COALESCE\(NULLIF\(mr\.price_per_liter, 0\), ccp\.price_per_liter, NULLIF\(cc\.price_per_liter, 0\), 400\)/);
  assert.match(dairyQuery.text, /prices\.effective_date <= mr\.date/);

  const totals = await ReportRepository.getDairyCollectorTotals({
    ownerUserId: 77,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
    runQuery: async () => ({ rows: [{ collectorUserId: 99, name: 'Collector A', assignedFarmerCount: 1, totalVolume: 10, grossAmount: 0, unpricedMilkCount: 1 }] }),
  });
  assert.equal(totals[0].grossAmount, null);
  assert.equal(totals[0].milkValueComplete, false);

  const settlementRows = await Reports.buildDairyCollectorSettlementRows({
    dairyUserId: 77,
    rangeStart: '2026-06-01',
    rangeEnd: '2026-06-15',
    repository: { getDairyCollectorTotals: async () => totals },
  });
  assert.equal(settlementRows[0].grossAmount, null);
  assert.equal(settlementRows[0].totalDeductions, null);
  assert.equal(settlementRows[0].netAmount, null);
  assert.equal(settlementRows[0].isReconciled, null);
});

test('Collector Dairy-owner lookup ignores revoked assignment history', async () => {
  let queryText;
  const ownerId = await ReportRepository.getCollectorDairyOwnerId(99, async (text, values) => {
    queryText = text;
    assert.deepEqual(values, [99]);
    return { rows: [] };
  });
  assert.equal(ownerId, null);
  assert.match(queryText, /revoked_at IS NULL/);
});

test('Dairy center selection changes only the owner-scoped center filter, not tenant identity', () => {
  const north = ReportRepository.buildDairyCollectorTotalsQuery({ ownerUserId: 77, rangeStart: '2026-06-01', rangeEnd: '2026-06-15', centerFilter: 'north site' });
  const south = ReportRepository.buildDairyCollectorTotalsQuery({ ownerUserId: 77, rangeStart: '2026-06-01', rangeEnd: '2026-06-15', centerFilter: 'south site' });
  const otherOwner = ReportRepository.buildDairyCollectorTotalsQuery({ ownerUserId: 88, rangeStart: '2026-06-01', rangeEnd: '2026-06-15', centerFilter: 'north site' });

  assert.deepEqual(north.values, [77, '2026-06-01', '2026-06-15', 'north site']);
  assert.deepEqual(south.values, [77, '2026-06-01', '2026-06-15', 'south site']);
  assert.deepEqual(otherOwner.values, [88, '2026-06-01', '2026-06-15', 'north site']);
  assert.match(otherOwner.text, /ca\.dairy_user_id = \$1/);
});

test('Collector daily farmer aggregation binds authenticated owner and assigned collector without canceled volume', async () => {
  let captured;
  await ReportRepository.getFarmerValidTotalsByDate({
    ownerUserId: 42,
    collectorUserId: 99,
    rangeStart: '2026-06-16',
    rangeEnd: '2026-06-30',
    runQuery: async (text, values) => {
      captured = { text, values };
      return { rows: [{ date: '2026-06-20', valid_liters: 40, original_liters: 45, lost_liters: 5, gross_amount: 16000 }] };
    },
  });

  assert.deepEqual(captured.values, [42, '2026-06-16', '2026-06-30', 99]);
  assert.match(captured.text, /mr\.owner_user_id = \$1/);
  assert.match(captured.text, /f\.collector_user_id = \$4/);
  assert.match(captured.text, /mr\.status = 'cancelled' THEN 0/);
  assert.match(captured.text, /prices\.effective_date <= mr\.date/);
});

test('historical farmer aggregate keys preserve PostgreSQL date-only values', async () => {
  const dailyLiters = await ReportRepository.getFarmerValidLitersByDate({
    ownerUserId: 42,
    rangeStart: '2026-06-16',
    rangeEnd: '2026-06-30',
    runQuery: async () => ({ rows: [{ date: new Date(2026, 5, 20), valid_liters: 40 }] }),
  });
  const dailyTotals = await ReportRepository.getFarmerValidTotalsByDate({
    ownerUserId: 42,
    rangeStart: '2026-06-16',
    rangeEnd: '2026-06-30',
    runQuery: async () => ({ rows: [{ date: new Date(2026, 5, 20), valid_liters: 40, original_liters: 45, lost_liters: 5, gross_amount: 16000 }] }),
  });

  assert.equal(dailyLiters.get('2026-06-20'), 40);
  assert.deepEqual(dailyTotals.get('2026-06-20'), { validLiters: 40, originalLiters: 45, lostLiters: 5, grossAmount: 16000, milkValueComplete: true });
});

test('Igenzura rya Nyirayo: computes signed base difference (-499,000 RWF), preserves non-account farmer funds, and tracks operational margins', async () => {
  const nyirayoEntries = [{
    date: '2026-10-01',
    volumeLiters: 521,
    effectiveVolumeLiters: 521,
    farmerLostLiters: 0,
    pricePerLiter: 400,
    status: 'valid',
  }];

  const farmers = [
    {
      farmerId: 101,
      farmerName: 'Kagina Jean',
      accountNumber: '400123456789',
      totalVolume: 1018.5,
      grossAmount: 407400,
      totalTransport: 10000,
      totalDeductions: 5000,
      netAmount: 392400,
      transportIsComplete: true,
      milkValueComplete: true,
    },
    {
      farmerId: 102,
      farmerName: 'Mukamana Claire',
      accountNumber: null,
      totalVolume: 750,
      grossAmount: 300000,
      totalTransport: 8000,
      totalDeductions: 4000,
      netAmount: 288000,
      transportIsComplete: true,
      milkValueComplete: true,
    },
  ];

  const repo = reportRepository({
    entries: nyirayoEntries,
    getFarmerTotals: async () => farmers,
    getPeriodTotals: async () => ({ totalVolume: 1768.5, totalAmount: 707400 }),
    getTotalDeductions: async () => 9000,
    getFarmerValidLitersByDate: async () => new Map([['2026-10-01', 1768.5]]),
    getFarmerValidTotalsByDate: async () => new Map([['2026-10-01', { validLiters: 1768.5, originalLiters: 1768.5, lostLiters: 0, grossAmount: 707400, milkValueComplete: true }]]),
    getOwnerIfishiHistory: async () => [{ validVolumeLiters: 521, pricePerLiter: 400, grossAmount: 208400 }],
  });

  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { periodType: 'first-half', month: 10, year: 2026 },
    repository: repo,
    settlementRepository: {
      getPeriodFinancials: async () => ({
        settlements: [],
        repayments: [],
        debts: [],
      }),
    },
  });

  // 1. Authoritative signed base difference: 208,400 - 707,400 = -499,000 (never forced to zero)
  assert.equal(summary.nyirayoMilkValue, 208400);
  assert.equal(summary.farmersMilkValue, 707400);
  assert.equal(summary.nyirayoBaseDifference, -499000);

  // 2. Traceable operational components
  assert.equal(summary.transportAmount, 18000);
  assert.equal(summary.farmerDeductions, 9000);
  assert.equal(summary.retainedNoAccountFarmerAmount, 288000);
  assert.equal(summary.unaccountedFarmersPool, 288000);

  // 3. Operational margin and Total after operations
  assert.equal(summary.nyirayoOperationalMargin, -498050); // -499,000 + 18,000 + 9,000 - 26,050 Ejoheza
  assert.equal(summary.nyirayoTotalAfterOperations, -210050); // -498,050 + 288,000

  // 4. Farmer Ledger integrity: all farmers retain full payables
  const acct = summary.settlementAccounting;
  assert.ok(acct, 'Settlement accounting should be available');
  assert.equal(acct.expectedFarmerPayable, 680400);
  assert.equal(acct.saccoDistributionInstruction, 392400);
  assert.equal(acct.retainedUnpaidAmount, 288000);
  assert.equal(acct.saccoDistributionInstruction + acct.retainedUnpaidAmount, acct.expectedFarmerPayable);

  // 5. Owner gross reconciliation preserves signed metrics
  assert.equal(acct.ownerGrossReconciliation.ownerGross, 208400);
  assert.equal(acct.ownerGrossReconciliation.farmerGross, 707400);
  assert.equal(acct.ownerGrossReconciliation.baseDifference, -499000);
  assert.equal(acct.ownerGrossReconciliation.transportAmount, 18000);
  assert.equal(acct.ownerGrossReconciliation.farmerDeductions, 9000);
  assert.equal(acct.ownerGrossReconciliation.retainedNoAccountFarmerAmount, 288000);
  assert.equal(acct.ownerGrossReconciliation.operationalMargin, -498050);
  assert.equal(acct.ownerGrossReconciliation.totalAfterOperations, -210050);

  // 6. Collector settlement row pass-through
  const row = summary.collectorSettlementRow;
  assert.equal(row.nyirayoMilkValue, 208400);
  assert.equal(row.farmersMilkValue, 707400);
  assert.equal(row.nyirayoBaseDifference, -499000);
  assert.equal(row.transportAmount, 18000);
  assert.equal(row.farmerDeductions, 9000);
  assert.equal(row.retainedNoAccountFarmerAmount, 288000);
  assert.equal(row.nyirayoOperationalMargin, -498050);
  assert.equal(row.nyirayoTotalAfterOperations, -210050);
});

test('Area A (Farmer Accounting) and Area B (Nyirayo Accounting) strictly separate 35,370 RWF deductions/transport gap and owner-name list routing', async () => {
  const nyirayoEntries = [
    { date: '2026-10-01', volumeLiters: 521, effectiveVolumeLiters: 521, pricePerLiter: 400, grossAmount: 208400, status: 'valid' },
  ];

  const farmers = [
    {
      farmerId: 201,
      farmerName: 'Gatete John (has account)',
      accountNumber: 'ACC-12345',
      totalVolume: 1018.5,
      grossAmount: 407400,
      totalTransport: 13370,
      totalDeductions: 6000,
      netAmount: 388030,
      transportIsComplete: true,
      milkValueComplete: true,
    },
    {
      farmerId: 202,
      farmerName: 'Mukamana Claire (no account)',
      accountNumber: null,
      totalVolume: 750,
      grossAmount: 300000,
      totalTransport: 10000,
      totalDeductions: 6000,
      netAmount: 284000,
      transportIsComplete: true,
      milkValueComplete: true,
    },
  ];

  const repo = reportRepository({
    entries: nyirayoEntries,
    getFarmerTotals: async () => farmers,
    getPeriodTotals: async () => ({ totalVolume: 1768.5, totalAmount: 707400 }),
    getTotalDeductions: async () => 12000,
    getFarmerValidLitersByDate: async () => new Map([['2026-10-01', 1768.5]]),
    getFarmerValidTotalsByDate: async () => new Map([['2026-10-01', { validLiters: 1768.5, originalLiters: 1768.5, lostLiters: 0, grossAmount: 707400, milkValueComplete: true }]]),
    getOwnerIfishiHistory: async () => [{ validVolumeLiters: 521, pricePerLiter: 400, grossAmount: 208400 }],
  });

  const summary = await Reports.getSummary({
    ownerUserId: 42,
    query: { periodType: 'first-half', month: 10, year: 2026 },
    repository: repo,
    settlementRepository: {
      getPeriodFinancials: async () => ({
        settlements: [],
        repayments: [],
        debts: [],
      }),
    },
  });

  // Area A: Farmer Accounting
  assert.equal(summary.farmersMilkValue, 707400); // Gross milk value
  assert.equal(summary.farmerTransportTotal, 23370); // 13,370 + 10,000
  assert.equal(summary.farmerDeductionsTotal, 12000); // 6,000 + 6,000
  const farmerGap = summary.farmerTransportTotal + summary.farmerDeductionsTotal;
  assert.equal(farmerGap, 35370); // Exact 35,370 gap
  assert.equal(summary.farmerPayableTotal, 672030); // 707,400 - 35,370 = 672,030
  assert.equal(summary.farmersMilkValue - farmerGap, summary.farmerPayableTotal);

  // Traceable routing within Area A
  assert.equal(summary.accountRoutedPayable, 388030); // Farmers with account numbers
  assert.equal(summary.ownerListRoutedPayable, 284000); // Farmers without account numbers (routed under Owner-name list)
  assert.equal(summary.accountRoutedPayable + summary.ownerListRoutedPayable, summary.farmerPayableTotal);

  // Area B: Nyirayo Accounting
  assert.equal(summary.nyirayoRecordedMilkValue, 208400);
  assert.equal(summary.farmersComparisonMilkValue, 707400);
  assert.equal(summary.nyirayoMilkDifference, -499000); // 208,400 - 707,400 = -499,000 (signed, never zeroed out)
  assert.equal(summary.nyirayoTransportAmount, 23370);
  assert.equal(summary.nyirayoDeductionsAmount, 12000);
  assert.equal(summary.nyirayoOwnAccountingBalance, -489680); // -499,000 + 23,370 + 12,000 - 26,050 Ejoheza
  assert.equal(summary.ownerNameListFarmerSettlementAmount, 284000); // Custodial funds under Owner-name list
  assert.equal(summary.nyirayoTotalWithOwnerList, -205680); // -489,680 + 284,000 = -205,680

  // Settlement reconciliation checks
  const acct = summary.settlementAccounting;
  assert.ok(acct);
  assert.equal(acct.farmersMilkValue, 707400);
  assert.equal(acct.farmerPayableTotal, 672030);
  assert.equal(acct.accountRoutedPayable, 388030);
  assert.equal(acct.ownerListRoutedPayable, 284000);
  assert.equal(acct.ownerGrossReconciliation.nyirayoRecordedMilkValue, 208400);
  assert.equal(acct.ownerGrossReconciliation.farmersComparisonMilkValue, 707400);
  assert.equal(acct.ownerGrossReconciliation.nyirayoMilkDifference, -499000);
  assert.equal(acct.ownerGrossReconciliation.nyirayoOwnAccountingBalance, -489680);
  assert.equal(acct.ownerGrossReconciliation.ownerNameListFarmerSettlementAmount, 284000);
  assert.equal(acct.ownerGrossReconciliation.nyirayoTotalWithOwnerList, -205680);
});

test('Closed Bank Accounting Equation for Collection Center: Direct Accounts + Owner Account Line = Total Buyer Money in Bank', async () => {
  const farmers = [
    {
      farmerId: 201,
      farmerName: 'Gatete Paul',
      accountNumber: '400987654321', // Bafite Konti
      totalVolume: 500,
      grossAmount: 200000,
      totalTransport: 0,
      totalDeductions: 5000,
      netAmount: 195000,
      transportIsComplete: true,
      milkValueComplete: true,
    },
    {
      farmerId: 202,
      farmerName: 'Nyiramana Beatrice',
      accountNumber: null, // Badafite Konti (routed to Owner line)
      totalVolume: 300,
      grossAmount: 120000,
      totalTransport: 0,
      totalDeductions: 3000,
      netAmount: 117000,
      transportIsComplete: true,
      milkValueComplete: true,
    },
  ];

  const repo = {
    getUserProfile: async () => ({ id: 50, name: 'Koperative Ikigo', accountType: 'COLLECTION_CENTER', role: 'admin' }),
    getCurrentCenterPrice: async () => ({ pricePerLiter: 400 }),
    getPeriodTotals: async () => ({ totalVolume: 800, totalAmount: 320000 }),
    getFarmerTotals: async () => farmers,
    getPeriodSummary: async () => ({ totalFarmers: 2, totalVolume: 800, totalAmount: 320000 }),
    getTotalFarmers: async () => 2,
    getTotalDeductions: async () => 8000,
    getTodayTotals: async () => ({ todayMorning: 0, todayEvening: 0, todayTotal: 0, todayAmount: 0 }),
    getMilkLossRecords: async () => [],
    getAccessibleCenters: async () => [{ centerName: 'Ikigo Gikuru', centerId: 1 }],
  };

  const settlementRepo = {
    getPeriodFinancials: async () => ({
      settlements: [],
      repayments: [],
      debts: [],
    }),
  };

  const summary = await Reports.getSummary({
    ownerUserId: 50,
    query: { periodType: 'first-half', month: 10, year: 2026, collectionCenter: 'Ikigo Gikuru' },
    repository: repo,
    settlementRepository: settlementRepo,
    now: new Date('2026-10-15T12:00:00Z'),
  });

  const totalBuyerMoney = summary.totalRevenueMonth; // 320,000 RWF
  const directAccounts = summary.accountRoutedPayable; // 195,000 RWF
  const ownerAccountLine = summary.nyirayoTotalWithOwnerList; // Owner Margin (8,000) + Custodial Cash (117,000) = 125,000 RWF

  assert.equal(directAccounts, 195000);
  assert.equal(summary.ownerNameListFarmerSettlementAmount, 117000);
  assert.equal(summary.nyirayoOwnAccountingBalance, 8000); // 0 base diff + 8,000 deductions
  assert.equal(ownerAccountLine, 125000);
  // 100% Closed Bank Balance Equation:
  assert.equal(directAccounts + ownerAccountLine, totalBuyerMoney);
  assert.equal(195000 + 125000, 320000);
});
