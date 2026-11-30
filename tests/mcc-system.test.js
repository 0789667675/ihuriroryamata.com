const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const mccService = require('../lib/services/mcc-service');
const mccPdfService = require('../lib/services/mcc-pdf-service');
const mccExcelService = require('../lib/services/mcc-excel-service');
const mccImportService = require('../lib/services/mcc-import-service');
const { requireAccountType } = require('../lib/security/account-access.js');

test('MCC Authorization: Collectors are strictly forbidden from MCC endpoints', () => {
  const collectorUser = { id: 10, email: 'collector@example.com', role: 'user', accountType: 'COLLECTOR' };
  const dairyUser = { id: 20, email: 'mcc@example.com', role: 'user', accountType: 'COLLECTION_CENTER' };

  // Collector attempting to access MCC endpoints must throw 403 Forbidden
  assert.throws(
    () => requireAccountType(collectorUser, 'COLLECTION_CENTER'),
    (err) => err.statusCode === 403 && err.code === 'ACCOUNT_TYPE_FORBIDDEN'
  );

  // MCC user is permitted
  assert.doesNotThrow(() => requireAccountType(dairyUser, 'COLLECTION_CENTER'));
});

test('MCC Service: getPeriodDates handles leap year, non-leap year, and all month lengths', () => {
  // February non-leap year (2026: 28 days)
  const feb2026P1 = mccService.getPeriodDates(2026, 2, 'first-half');
  assert.equal(feb2026P1.startDate, '2026-02-01');
  assert.equal(feb2026P1.endDate, '2026-02-15');

  const feb2026P2 = mccService.getPeriodDates(2026, 2, 'second-half');
  assert.equal(feb2026P2.startDate, '2026-02-16');
  assert.equal(feb2026P2.endDate, '2026-02-28');

  // February leap year (2024: 29 days)
  const feb2024P2 = mccService.getPeriodDates(2024, 2, 'second-half');
  assert.equal(feb2024P2.startDate, '2024-02-16');
  assert.equal(feb2024P2.endDate, '2024-02-29');

  // 30-day month (April)
  const aprP2 = mccService.getPeriodDates(2026, 4, 'second-half');
  assert.equal(aprP2.startDate, '2026-04-16');
  assert.equal(aprP2.endDate, '2026-04-30');

  // 31-day month (December)
  const decP2 = mccService.getPeriodDates(2026, 12, 'second-half');
  assert.equal(decP2.startDate, '2026-12-16');
  assert.equal(decP2.endDate, '2026-12-31');

  // Monthly full range
  const novMonthly = mccService.getPeriodDates(2026, 11, 'monthly');
  assert.equal(novMonthly.startDate, '2026-11-01');
  assert.equal(novMonthly.endDate, '2026-11-30');
});

test('MCC Service: Mode A calculates Collector-only payroll without farmer requirements', async () => {
  const mockRepo = {
    getSettings: async () => ({
      accountingMode: 'MODE_A',
      farmerAccountingEnabled: false,
      baseMilkPrice: 350,
      additionalRate: 0,
    }),
    listCollectors: async () => [
      { id: 1, name: 'John Mugabo', collectorCode: 'COL-001', customPricePerLiter: null, customAdditionalRate: null },
      { id: 2, name: 'Jean Claude', collectorCode: 'COL-002', customPricePerLiter: 360, customAdditionalRate: 15 },
    ],
    listDailyMilk: async () => [
      { mccCollectorId: 1, morningLiters: 100.5, eveningLiters: 49.5, totalLiters: 150.0, status: 'valid', recordDate: '2026-11-01' },
      { mccCollectorId: 1, morningLiters: 80.0, eveningLiters: 70.0, totalLiters: 150.0, status: 'valid', recordDate: '2026-11-02' },
      { mccCollectorId: 2, morningLiters: 200.0, eveningLiters: 100.0, totalLiters: 300.0, status: 'valid', recordDate: '2026-11-01' },
      { mccCollectorId: 1, morningLiters: 500.0, eveningLiters: 500.0, totalLiters: 1000.0, status: 'voided', recordDate: '2026-11-03' }, // Voided: must be excluded!
    ],
    listFinancials: async () => [
      { mccCollectorId: 1, amount: 5000, category: 'Transport' },
      { mccCollectorId: 1, amount: 2000, category: 'Veterinary' },
      { mccCollectorId: 2, amount: 8000, category: 'Transport' },
    ],
    listFarmers: async () => ({ data: [] }),
  };

  const periodData = await mccService.calculatePeriodData({
    ownerUserId: 99,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    repository: mockRepo,
  });

  // Verify farmer records are completely empty in Mode A
  assert.equal(periodData.farmers.length, 0);

  // Verify collector 1 (standard base price 350, additional rate 0, permanent Ejoheza 50 RWF/L)
  const col1 = periodData.collectors.find((c) => c.collectorId === 1);
  assert.equal(col1.totalLiters, 300); // 150 + 150 (voided 1000 excluded)
  assert.equal(col1.pricePerLiter, 350);
  assert.equal(col1.additionalRate, 0);
  assert.equal(col1.grossAmount, 105000); // 300 * 350
  assert.equal(col1.ejohezaRate, 50);
  assert.equal(col1.ejohezaAmount, 15000); // 300 * 50 RWF
  assert.equal(col1.otherDeductionsAmount, 7000); // 5000 + 2000
  assert.equal(col1.deductionsAmount, 22000); // 15000 (Ejoheza) + 7000 (other)
  assert.equal(col1.netAmount, 83000); // 105000 - 22000
  assert.equal(col1.deliveryDaysCount, 2);

  // Verify collector 2 (custom price 360, custom additional rate 15 -> rate 375, permanent Ejoheza 50 RWF/L)
  const col2 = periodData.collectors.find((c) => c.collectorId === 2);
  assert.equal(col2.totalLiters, 300);
  assert.equal(col2.pricePerLiter, 360);
  assert.equal(col2.additionalRate, 15);
  assert.equal(col2.grossAmount, 112500); // 300 * (360 + 15)
  assert.equal(col2.ejohezaRate, 50);
  assert.equal(col2.ejohezaAmount, 15000); // 300 * 50 RWF
  assert.equal(col2.otherDeductionsAmount, 8000);
  assert.equal(col2.deductionsAmount, 23000); // 15000 + 8000
  assert.equal(col2.netAmount, 89500); // 112500 - 23000

  // Verify period totals
  assert.equal(periodData.totalVolume, 600);
  assert.equal(periodData.totalGross, 217500);
  assert.equal(periodData.totalEjoheza, 30000); // 15000 + 15000
  assert.equal(periodData.totalOtherDeductions, 15000); // 7000 + 8000
  assert.equal(periodData.totalDeductions, 45000); // 30000 + 15000
  assert.equal(periodData.totalNet, 172500); // 217500 - 45000
});

test('MCC Service: Mode B calculates Collector Payroll WITH optional farmer distribution', async () => {
  const mockRepo = {
    getSettings: async () => ({
      accountingMode: 'MODE_B',
      farmerAccountingEnabled: true,
      baseMilkPrice: 350,
      additionalRate: 0,
    }),
    listCollectors: async () => [
      { id: 1, name: 'John Mugabo', collectorCode: 'COL-001', customPricePerLiter: 350, customAdditionalRate: 0 },
    ],
    listFarmers: async () => ({
      data: [
        { id: 101, mccCollectorId: 1, collectorName: 'John Mugabo', name: 'Faustin Rukundo', farmerCode: 'F-001' },
        { id: 102, mccCollectorId: 1, collectorName: 'John Mugabo', name: 'Beata Mukamana', farmerCode: 'F-002' },
      ],
    }),
    listDailyMilk: async () => [
      { mccCollectorId: 1, mccFarmerId: 101, morningLiters: 40, eveningLiters: 20, totalLiters: 60, status: 'valid', recordDate: '2026-11-01' },
      { mccCollectorId: 1, mccFarmerId: 102, morningLiters: 50, eveningLiters: 30, totalLiters: 80, status: 'valid', recordDate: '2026-11-01' },
    ],
    listFinancials: async () => [
      { mccCollectorId: 1, mccFarmerId: 101, amount: 1500, category: 'Feed' },
      { mccCollectorId: 1, mccFarmerId: null, amount: 3000, category: 'Collector Transport' },
    ],
  };

  const periodData = await mccService.calculatePeriodData({
    ownerUserId: 99,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    repository: mockRepo,
  });

  // Verify farmer distribution (independent Ejoheza deduction per farmer)
  assert.equal(periodData.farmers.length, 2);
  const f1 = periodData.farmers.find((f) => f.farmerId === 101);
  assert.equal(f1.totalLiters, 60);
  assert.equal(f1.grossAmount, 21000); // 60 * 350
  assert.equal(f1.ejohezaRate, 50);
  assert.equal(f1.ejohezaAmount, 3000); // 60 * 50
  assert.equal(f1.otherDeductionsAmount, 1500); // Feed
  assert.equal(f1.deductionsAmount, 4500); // 3000 (Ejoheza) + 1500 (other)
  assert.equal(f1.netAmount, 16500); // 21000 - 4500

  const f2 = periodData.farmers.find((f) => f.farmerId === 102);
  assert.equal(f2.totalLiters, 80);
  assert.equal(f2.grossAmount, 28000); // 80 * 350
  assert.equal(f2.ejohezaRate, 50);
  assert.equal(f2.ejohezaAmount, 4000); // 80 * 50
  assert.equal(f2.otherDeductionsAmount, 0);
  assert.equal(f2.deductionsAmount, 4000); // 4000 (Ejoheza) + 0
  assert.equal(f2.netAmount, 24000); // 28000 - 4000

  // Collector payroll total combines all farmer deliveries with independent collector Ejoheza
  const col = periodData.collectors[0];
  assert.equal(col.totalLiters, 140); // 60 + 80
  assert.equal(col.grossAmount, 49000); // 140 * 350
  assert.equal(col.ejohezaRate, 50);
  assert.equal(col.ejohezaAmount, 7000); // 140 * 50
  assert.equal(col.otherDeductionsAmount, 3000); // Collector's own deductions only (Transport 3000); farmer feed (1500) is NOT added to collector
  assert.equal(col.deductionsAmount, 10000); // 7000 (Ejoheza) + 3000 (Transport)
  assert.equal(col.netAmount, 39000); // 49000 - 10000 (collector payroll does not double-deduct farmer deductions)
});

test('MCC Service: Mode B cannot be finalized by the legacy single-approval endpoint', async () => {
  const mockRepo = {
    getSettings: async () => ({ accountingMode: 'MODE_B', farmerAccountingEnabled: true }),
  };

  await assert.rejects(
    () => mccService.approvePeriod({
      ownerUserId: 100,
      actorId: 100,
      periodType: 'first-half',
      year: 2026,
      month: 11,
      repository: mockRepo,
    }),
    (error) => error.statusCode === 409 && error.code === 'MCC_MODE_B_DUAL_APPROVAL_REQUIRED'
  );
});

test('MCC Service: Approval freezes historical figures and prevents retroactive modifications', async () => {
  let savedPeriod = null;
  const mockRepo = {
    getSettings: async () => ({ baseMilkPrice: 350, accountingMode: 'MODE_A', farmerAccountingEnabled: false }),
    listCollectors: async () => [{ id: 1, name: 'John Mugabo', collectorCode: 'COL-001', customPricePerLiter: 350 }],
    listDailyMilk: async () => [{ mccCollectorId: 1, morningLiters: 50, eveningLiters: 50, totalLiters: 100, status: 'valid', recordDate: '2026-11-01' }],
    listFinancials: async () => [],
    listFarmers: async () => ({ data: [] }),
    upsertAccountingPeriod: async (userId, data) => {
      savedPeriod = { id: 777, ...data, status: 'Approved', totalPaid: 0 };
      return savedPeriod;
    },
    upsertPayrollRecord: async () => ({ id: 888 }),
    listPayrollRecords: async () => [{ id: 888, mccCollectorId: 1, grossAmount: 35000, netAmount: 30000, amountPaid: 0, paymentStatus: 'Approved' }],
    recordAudit: async () => ({ id: 999 }),
    getAccountingPeriod: async () => savedPeriod,
  };

  // Approve period when price is 350 (100L * 350 = 35,000 gross, Ejoheza 100L * 50 = 5,000, Net = 30,000)
  const approved = await mccService.approvePeriod({
    ownerUserId: 100,
    actorId: 100,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    repository: mockRepo,
  });

  assert.equal(approved.status, 'Approved');
  assert.equal(approved.snapshotData.totalGross, 35000); // 100 * 350
  assert.equal(approved.snapshotData.totalEjoheza, 5000); // 100 * 50
  assert.equal(approved.snapshotData.totalNet, 30000); // 35000 - 5000

  // When subsequent reads happen, getPeriodSummary returns the frozen snapshot
  const summary = await mccService.getPeriodSummary({
    ownerUserId: 100,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    repository: mockRepo,
  });

  assert.equal(summary.isFrozen, true);
  assert.equal(summary.totalGross, 35000);
  assert.equal(summary.totalEjoheza, 5000);
  assert.equal(summary.totalNet, 30000);
});

test('MCC Service: Monthly Consolidation combines Period 1 and Period 2 without duplicate count', async () => {
  const p1Summary = {
    totalVolume: 5000,
    totalGross: 1750000,
    totalDeductions: 100000,
    totalNet: 1650000,
    totalPaid: 1650000,
    collectors: [
      { collectorId: 1, totalLiters: 5000, grossAmount: 1750000, deductionsAmount: 100000, netAmount: 1650000 },
    ],
    payrollRecords: [
      { mccCollectorId: 1, amountPaid: 1650000 },
    ],
    farmers: [],
  };

  const p2Summary = {
    totalVolume: 6000,
    totalGross: 2100000,
    totalDeductions: 150000,
    totalNet: 1950000,
    totalPaid: 1500000,
    collectors: [
      { collectorId: 1, totalLiters: 6000, grossAmount: 2100000, deductionsAmount: 150000, netAmount: 1950000 },
    ],
    payrollRecords: [
      { mccCollectorId: 1, amountPaid: 1500000 },
    ],
    farmers: [],
  };

  const mockRepo = {
    getAccountingPeriod: async (userId, filter) => {
      if (filter.periodType === 'first-half') return { id: 10, status: 'Approved', snapshotData: p1Summary, totalNet: 1650000, totalPaid: 1650000 };
      if (filter.periodType === 'second-half') return { id: 11, status: 'Approved', snapshotData: p2Summary, totalNet: 1950000, totalPaid: 1500000 };
      return null;
    },
    listPayrollRecords: async (userId, periodId) => {
      if (periodId === 10) return p1Summary.payrollRecords;
      return p2Summary.payrollRecords;
    },
    getSettings: async () => ({ accountingMode: 'MODE_A', farmerAccountingEnabled: false }),
    listCollectors: async () => [{ id: 1, name: 'John Mugabo', collectorCode: 'COL-001' }],
    listFarmers: async () => ({ data: [] }),
  };

  const monthly = await mccService.getMonthlyConsolidation({
    ownerUserId: 99,
    year: 2026,
    month: 11,
    repository: mockRepo,
  });

  assert.equal(monthly.totalVolume, 11000); // 5000 + 6000
  assert.equal(monthly.totalGross, 3850000); // 1750000 + 2100000
  assert.equal(monthly.totalDeductions, 250000); // 100000 + 150000
  assert.equal(monthly.totalNet, 3600000); // 1650000 + 1950000
  assert.equal(monthly.totalPaid, 3150000); // 1650000 + 1500000
  assert.equal(monthly.outstandingBalance, 450000); // 3600000 - 3150000

  // Collector monthly merged
  const col = monthly.collectors[0];
  assert.equal(col.period1Liters, 5000);
  assert.equal(col.period2Liters, 6000);
  assert.equal(col.totalLiters, 11000);
  assert.equal(col.netAmount, 3600000);
  assert.equal(col.amountPaid, 3150000);
  assert.equal(col.remainingBalance, 450000);
  assert.equal(col.paymentStatus, 'Partially paid');
});

test('MCC PDF Service: Generates all 7 official printable A4 PDF documents and verifies PDF layout & geometry', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

  const sampleOrg = {
    orgName: 'IHURIRO RY AMATA - MCC NYAMAGABE',
    orgCode: 'MCC-NYA-01',
    phone: '0788123456',
    email: 'mcc.nyamagabe@ihuriroryamata.com',
    district: 'Nyamagabe',
    sector: 'Gasaka',
  };

  const sampleCollector = {
    id: 1,
    collectorName: 'Kwizera Pierre',
    collectorCode: 'COL-001',
    phone: '0788998877',
    bankName: 'BK',
    accountNumber: '10002938481',
    nationalId: '1198580012345678',
    pricePerLiter: 350,
    grossAmount: 539000,
    totalLiters: 1540,
    deductionsAmount: 39000,
    netAmount: 500000,
    amountPaid: 500000,
    remainingBalance: 0,
    paymentStatus: 'Paid',
  };

  const sampleFarmer = {
    id: 10,
    farmerName: 'Habimana Emmanuel',
    farmerCode: 'F-001',
    nationalId: '1199080012345678',
    phone: '0788112233',
    bankName: 'BPR',
    accountNumber: '4001234567',
    collectorName: 'Kwizera Pierre',
    pricePerLiter: 350,
    grossAmount: 147000,
    totalLiters: 420,
    deductionsAmount: 7000,
    netAmount: 140000,
    amountPaid: 0,
    remainingBalance: 140000,
  };

  // Helper to extract parsed text and dimensions
  async function inspectPdf(pdfBuffer, expectedOrientation = 'portrait') {
    assert.ok(Buffer.isBuffer(pdfBuffer) && pdfBuffer.length > 500);
    const parsed = await pdfjs.getDocument({ data: new Uint8Array(pdfBuffer) }).promise;
    assert.ok(parsed.numPages >= 1);

    const firstPage = await parsed.getPage(1);
    const viewport = firstPage.getViewport({ scale: 1.0 });

    // A4 dimensions in points: 595.28 x 841.89
    if (expectedOrientation === 'portrait') {
      assert.ok(Math.abs(viewport.width - 595.28) < 1, `Portrait width expected 595.28, got ${viewport.width}`);
      assert.ok(Math.abs(viewport.height - 841.89) < 1, `Portrait height expected 841.89, got ${viewport.height}`);
    } else {
      assert.ok(Math.abs(viewport.width - 841.89) < 1, `Landscape width expected 841.89, got ${viewport.width}`);
      assert.ok(Math.abs(viewport.height - 595.28) < 1, `Landscape height expected 595.28, got ${viewport.height}`);
    }

    const textPages = [];
    for (let i = 1; i <= parsed.numPages; i++) {
      const p = await parsed.getPage(i);
      const c = await p.getTextContent();
      textPages.push(c.items.map((item) => item.str).join(' '));
    }
    const fullText = textPages.join(' ');

    // Identity assertions
    assert.ok(fullText.includes("IHURIRO RY'AMATA"), 'Must include IHURIRO RY AMATA branding');
    assert.ok(fullText.includes("MCC NYAMAGABE"), 'Must include MCC organization name');
    assert.ok(!fullText.includes("KABIR"), 'Must not include reference cooperative name KABIR');
    assert.ok(!fullText.includes("Blessed Dairies"), 'Must not include reference dairy name Blessed Dairies');
    assert.ok(!fullText.includes("Lakib"), 'Must not include reference dairy name Lakib');

    return { numPages: parsed.numPages, fullText, viewport };
  }

  // 1. Individual Collector Payroll Statement (Portrait)
  const doc1 = await mccPdfService.renderIndividualCollectorPayroll({
    org: sampleOrg,
    period: '2026-11-01 – 2026-11-15',
    collector: sampleCollector,
    milkEntries: [
      { recordDate: '2026-11-01', morningLiters: 50, eveningLiters: 50, totalLiters: 100, pricePerLiter: 350, totalAmount: 35000 },
      { recordDate: '2026-11-02', morningLiters: 60, eveningLiters: 40, totalLiters: 100, pricePerLiter: 350, totalAmount: 35000 },
    ],
    deductions: [
      { category: 'Transport', amount: 25000, description: 'Ubwikorezi bw amata' },
      { category: 'Veterinary', amount: 14000, description: 'Imiti' },
    ],
  });
  const res1 = await inspectPdf(doc1, 'portrait');
  assert.ok(res1.fullText.includes('IFISHI Y\'UBWISHYU BW\'UMUCUNDA'));
  assert.ok(res1.fullText.includes('Kwizera Pierre'));
  assert.ok(res1.fullText.includes('500,000 RWF')); // Net payable
  assert.ok(res1.fullText.includes('Ibyemejwe na (Approved By)')); // Endorsement signature area
  assert.ok(res1.fullText.includes('Umukono / Date:'));

  // 2. Consolidated Collector Payroll (Landscape)
  const doc2 = await mccPdfService.renderConsolidatedCollectorPayroll({
    org: sampleOrg,
    period: '2026-11-01 – 2026-11-15',
    collectors: [sampleCollector],
  });
  const res2 = await inspectPdf(doc2, 'landscape');
  assert.ok(res2.fullText.includes('PAYROLL Y\'ABACUNDA BOSE HAMWE'));
  assert.ok(res2.fullText.includes('Kwizera Pierre'));
  assert.ok(res2.fullText.includes('Ibyateguwe na (Prepared By)'));

  // 3. Optional Individual Farmer Statement (Portrait)
  const doc3 = await mccPdfService.renderIndividualFarmerStatement({
    org: sampleOrg,
    period: '2026-11-01 – 2026-11-15',
    farmer: sampleFarmer,
    collector: sampleCollector,
    milkEntries: [
      { recordDate: '2026-11-01', morningLiters: 15, eveningLiters: 15, totalLiters: 30, pricePerLiter: 350, totalAmount: 10500 },
    ],
    deductions: [{ category: 'Feed', amount: 7000, description: 'Ibiryo by inka' }],
  });
  const res3 = await inspectPdf(doc3, 'portrait');
  assert.ok(res3.fullText.includes('IFISHI Y\'UMWOROZI'));
  assert.ok(res3.fullText.includes('Habimana Emmanuel'));
  assert.ok(res3.fullText.includes('140,000 RWF'));

  // 4. Optional Collector-Grouped Farmer Statement (Landscape)
  const doc4 = await mccPdfService.renderCollectorGroupedFarmerStatement({
    org: sampleOrg,
    period: '2026-11-01 – 2026-11-15',
    collector: sampleCollector,
    farmers: [sampleFarmer],
  });
  const res4 = await inspectPdf(doc4, 'landscape');
  assert.ok(res4.fullText.includes('KWIZERA PIERRE'));
  assert.ok(res4.fullText.includes('Habimana Emmanuel'));

  // 5. Optional Consolidated Farmer Distribution Statement (Landscape)
  const doc5 = await mccPdfService.renderConsolidatedFarmerDistribution({
    org: sampleOrg,
    period: '2026-11-01 – 2026-11-15',
    farmers: [sampleFarmer],
  });
  const res5 = await inspectPdf(doc5, 'landscape');
  assert.ok(res5.fullText.includes("URUTONDE RW'IYISHYURWA"));
  assert.ok(res5.fullText.includes('FARMER PAYMENT DISTRIBUTION REGISTER') || res5.fullText.includes('DISTRIBUTION SCHEDULE'));

  // 6. MCC 15-Day Accounting Report (Landscape)
  const doc6 = await mccPdfService.render15DayAccountingReport({
    org: sampleOrg,
    period: '2026-11-01 – 2026-11-15',
    summary: {
      totalVolume: 12500,
      totalGross: 4375000,
      totalDeductions: 250000,
      netPayable: 4125000,
      totalNet: 4125000,
      amountPaid: 4000000,
      totalPaid: 4000000,
      outstandingBalance: 125000,
      status: 'Approved',
      collectors: [sampleCollector],
      farmers: [sampleFarmer],
    },
  });
  const res6 = await inspectPdf(doc6, 'landscape');
  assert.ok(res6.fullText.includes('RAPORO Y\'UKWEZI Y\'IMINSI 15 (MCC)'));
  assert.ok(res6.fullText.includes('4,125,000 RWF'));

  // 7. MCC Monthly Accounting Report (Landscape)
  const doc7 = await mccPdfService.renderMonthlyAccountingReport({
    org: sampleOrg,
    year: 2026,
    month: 11,
    monthly: {
      totalVolume: 26500,
      totalGross: 9275000,
      totalDeductions: 550000,
      totalNet: 8725000,
      totalPaid: 8125000,
      outstandingBalance: 600000,
      period1: { totalVolume: 12500, totalGross: 4375000, totalDeductions: 250000, totalNet: 4125000, totalPaid: 4125000, outstandingBalance: 0 },
      period2: { totalVolume: 14000, totalGross: 4900000, totalDeductions: 300000, totalNet: 4600000, totalPaid: 4000000, outstandingBalance: 600000 },
      collectors: [{
        collectorName: 'Kwizera Pierre',
        bankName: 'BK',
        accountNumber: '10002938481',
        period1Liters: 7000,
        period2Liters: 8000,
        totalLiters: 15000,
        grossAmount: 5250000,
        deductionsAmount: 250000,
        netAmount: 5000000,
        remainingBalance: 0,
      }],
      farmers: [],
    },
  });
  const res7 = await inspectPdf(doc7, 'landscape');
  assert.ok(res7.fullText.includes("RAPORO N'IBARURAMARI RUSANGE"));
  assert.ok(res7.fullText.includes('MONTHLY CONSOLIDATED ACCOUNTING REPORT'));
  assert.ok(res7.fullText.includes('8,725,000 RWF'));
});

test('MCC PDF Multi-Page Continuation: Automatically wraps rows across pages and preserves summary totals', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

  const sampleOrg = {
    orgName: 'IHURIRO RY AMATA - MCC NYAMAGABE',
    orgCode: 'MCC-NYA-01',
    phone: '0788123456',
  };

  // Generate 45 collectors to force multi-page table continuation
  const largeCollectorList = Array.from({ length: 45 }, (_, idx) => ({
    id: idx + 1,
    collectorName: `Umucunda Pierre ${idx + 1}`,
    collectorCode: `COL-${String(idx + 1).padStart(3, '0')}`,
    phone: `07880000${String(idx).padStart(2, '0')}`,
    bankName: 'BK',
    accountNumber: `1000293848${idx}`,
    nationalId: `11985800123456${String(idx).padStart(2, '0')}`,
    pricePerLiter: 350,
    grossAmount: 350000,
    totalLiters: 1000,
    deductionsAmount: 20000,
    netAmount: 330000,
    amountPaid: 330000,
    remainingBalance: 0,
    paymentStatus: 'Paid',
  }));

  const doc = await mccPdfService.renderConsolidatedCollectorPayroll({
    org: sampleOrg,
    period: '2026-11-01 – 2026-11-15',
    collectors: largeCollectorList,
  });

  const parsed = await pdfjs.getDocument({ data: new Uint8Array(doc) }).promise;
  assert.ok(parsed.numPages >= 2, `Expected at least 2 pages for 45 rows, got ${parsed.numPages}`);

  // Inspect page 1 and page 2
  const p1 = await parsed.getPage(1);
  const p2 = await parsed.getPage(2);
  const c1 = (await p1.getTextContent()).items.map((i) => i.str).join(' ');
  const c2 = (await p2.getTextContent()).items.map((i) => i.str).join(' ');

  assert.ok(c1.includes('Umucunda Pierre 1'));
  assert.ok(c2.includes('Umucunda Pierre 45'));
});

test('Strict Protection: Collector account functionality remains isolated from MCC', () => {
  const workspace = fs.readFileSync(path.join(__dirname, '..', 'app', 'workspace.tsx'), 'utf8');

  // Verify Collector accountType check
  assert.match(workspace, /isCollector = !!user && user\.role !== 'super_admin' && user\.accountType === 'COLLECTOR'/);
  assert.match(workspace, /isDairy = !!user && user\.role !== 'super_admin' && user\.accountType === 'COLLECTION_CENTER'/);

  // Verify Collector views remain intact and not replaced
  assert.match(workspace, /const renderDeductions = \(\) =>/);
  assert.match(workspace, /const renderSettlements = \(\) =>/);
  assert.match(workspace, /const renderUkwezi = \(\) =>/);
  assert.match(workspace, /tab === 'settlements' && \(isCollector \|\| isDairy\) \? renderSettlements\(\) : null/);
});

test('Permanent Ejoheza statutory deduction: 50 RWF/L calculated independently per entity without pooling', async () => {
  const mockRepo = {
    getSettings: async () => ({
      accountingMode: 'MODE_B',
      farmerAccountingEnabled: true,
      baseMilkPrice: 400,
      additionalRate: 0,
    }),
    listCollectors: async () => [
      { id: 10, name: 'Umucunda Alpha', collectorCode: 'COL-A', customPricePerLiter: 420, customAdditionalRate: 10 },
      { id: 20, name: 'Umucunda Beta', collectorCode: 'COL-B', customPricePerLiter: 400, customAdditionalRate: 0 },
    ],
    listFarmers: async () => ({
      data: [
        { id: 101, mccCollectorId: 10, collectorName: 'Umucunda Alpha', name: 'Umworozi Kamanzi', farmerCode: 'F-01' },
        { id: 102, mccCollectorId: 10, collectorName: 'Umucunda Alpha', name: 'Umworozi Gasana', farmerCode: 'F-02' },
        { id: 201, mccCollectorId: 20, collectorName: 'Umucunda Beta', name: 'Umworozi Mutanguha', farmerCode: 'F-03' },
      ],
    }),
    listDailyMilk: async () => [
      // Alpha's farmers
      { mccCollectorId: 10, mccFarmerId: 101, morningLiters: 120, eveningLiters: 80, totalLiters: 200, status: 'valid', recordDate: '2026-11-01' },
      { mccCollectorId: 10, mccFarmerId: 102, morningLiters: 300, eveningLiters: 200, totalLiters: 500, status: 'valid', recordDate: '2026-11-01' },
      // Beta's farmers
      { mccCollectorId: 20, mccFarmerId: 201, morningLiters: 50, eveningLiters: 50, totalLiters: 100, status: 'valid', recordDate: '2026-11-01' },
      // Invalid milk: MUST NOT be counted in Ejoheza!
      { mccCollectorId: 10, mccFarmerId: 101, morningLiters: 999, eveningLiters: 999, totalLiters: 1998, status: 'spoiled', recordDate: '2026-11-02' },
    ],
    listFinancials: async () => [
      { mccCollectorId: 10, mccFarmerId: 101, amount: 4000, category: 'Veterinary' },
      { mccCollectorId: 10, mccFarmerId: null, amount: 6000, category: 'Equipment' },
    ],
  };

  const periodData = await mccService.calculatePeriodData({
    ownerUserId: 123,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    repository: mockRepo,
  });

  // Verify Farmer 101 (200L):
  const f101 = periodData.farmers.find((f) => f.farmerId === 101);
  assert.equal(f101.totalLiters, 200); // spoiled 1998 excluded!
  assert.equal(f101.grossAmount, 80000); // 200 * 400
  assert.equal(f101.ejohezaRate, 50);
  assert.equal(f101.ejohezaAmount, 10000); // 200 * 50 RWF
  assert.equal(f101.otherDeductionsAmount, 4000);
  assert.equal(f101.deductionsAmount, 14000); // 10000 + 4000
  assert.equal(f101.netAmount, 66000); // 80000 - 14000

  // Verify Farmer 102 (500L):
  const f102 = periodData.farmers.find((f) => f.farmerId === 102);
  assert.equal(f102.totalLiters, 500);
  assert.equal(f102.grossAmount, 200000); // 500 * 400
  assert.equal(f102.ejohezaRate, 50);
  assert.equal(f102.ejohezaAmount, 25000); // 500 * 50 RWF
  assert.equal(f102.deductionsAmount, 25000); // no other deductions
  assert.equal(f102.netAmount, 175000); // 200000 - 25000

  // Verify Farmer 201 (100L):
  const f201 = periodData.farmers.find((f) => f.farmerId === 201);
  assert.equal(f201.totalLiters, 100);
  assert.equal(f201.grossAmount, 40000);
  assert.equal(f201.ejohezaAmount, 5000); // 100 * 50 RWF
  assert.equal(f201.netAmount, 35000);

  // Verify Collector Alpha: (200 + 500 = 700L at 420 + 10 = 430 RWF/L)
  const colAlpha = periodData.collectors.find((c) => c.collectorId === 10);
  assert.equal(colAlpha.totalLiters, 700);
  assert.equal(colAlpha.grossAmount, 301000); // 700 * 430
  assert.equal(colAlpha.ejohezaRate, 50);
  assert.equal(colAlpha.ejohezaAmount, 35000); // 700 * 50 RWF (independent collector Ejoheza)
  assert.equal(colAlpha.otherDeductionsAmount, 6000); // Collector's own deductions only; farmer veterinary (4000) is NOT added to collector!
  assert.equal(colAlpha.deductionsAmount, 41000); // 35000 (Ejoheza) + 6000 (other)
  assert.equal(colAlpha.netAmount, 260000); // 301000 - 41000

  // Verify Collector Beta: (100L at 400 RWF/L)
  const colBeta = periodData.collectors.find((c) => c.collectorId === 20);
  assert.equal(colBeta.totalLiters, 100);
  assert.equal(colBeta.grossAmount, 40000);
  assert.equal(colBeta.ejohezaAmount, 5000); // 100 * 50 RWF
  assert.equal(colBeta.deductionsAmount, 5000);
  assert.equal(colBeta.netAmount, 35000);

  // Period totals for collectors
  assert.equal(periodData.totalVolume, 800); // 700 + 100
  assert.equal(periodData.totalGross, 341000); // 301000 + 40000
  assert.equal(periodData.totalEjoheza, 40000); // 35000 + 5000
  assert.equal(periodData.totalDeductions, 46000); // 41000 + 5000
  assert.equal(periodData.totalNet, 295000); // 341000 - 46000
});

test('MCC Ejoheza Deduplication: Ignores manual ejoheza entry in financials and avoids double counting', async () => {
  const mockRepo = {
    getSettings: async () => ({ accountingMode: 'MODE_A', baseMilkPrice: 400, additionalRate: 0 }),
    listCollectors: async () => [{ id: 1, name: 'Pierre', customPricePerLiter: 400, customAdditionalRate: 0 }],
    listDailyMilk: async () => [
      { mccCollectorId: 1, morningLiters: 1000, eveningLiters: 0, totalLiters: 1000, status: 'valid', recordDate: '2026-11-01' },
    ],
    listFinancials: async () => [
      // Suppose an operator manually typed 'Ejoheza' into financial records
      { mccCollectorId: 1, amount: 50000, category: 'Ejoheza' },
      { mccCollectorId: 1, amount: 10000, category: 'Advance' },
    ],
    listFarmers: async () => ({ data: [] }),
  };

  const periodData = await mccService.calculatePeriodData({
    ownerUserId: 99,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    repository: mockRepo,
  });

  const col = periodData.collectors[0];
  assert.equal(col.totalLiters, 1000);
  assert.equal(col.grossAmount, 400000); // 1000 * 400
  assert.equal(col.ejohezaAmount, 50000); // 1000 * 50 RWF
  // Manual ejoheza must be excluded from other deductions so it is NOT double counted!
  assert.equal(col.otherDeductionsAmount, 10000); // only Advance
  assert.equal(col.deductionsAmount, 60000); // 50000 (Ejoheza) + 10000 (Advance)
  assert.equal(col.netAmount, 340000); // 400000 - 60000 (incorporates Ejoheza exactly once!)
});

test('MCC Excel Export Service: Generates all required Excel spreadsheets with exact headers, Ejoheza, and totals', async () => {
  const XLSX = require('xlsx');
  const mccExcelService = require('../lib/services/mcc-excel-service.js');

  const sampleOrg = {
    orgName: 'IHURIRO RY AMATA - MCC NYAMAGABE',
    phone: '0788123456',
  };

  const sampleCollector = {
    collectorId: 1,
    id: 1,
    collectorName: 'Kwizera Pierre',
    collectorCode: 'COL-001',
    phone: '0788998877',
    bankName: 'BK',
    accountNumber: '10002938481',
    nationalId: '1198580012345678',
    pricePerLiter: 400,
    additionalRate: 20,
    totalLiters: 1500,
    grossAmount: 630000,
    ejohezaAmount: 75000,
    otherDeductionsAmount: 25000,
    deductionsAmount: 100000,
    netAmount: 530000,
    amountPaid: 500000,
    remainingBalance: 30000,
    paymentStatus: 'Partially paid',
  };

  const sampleFarmers = [
    {
      farmerId: 101,
      farmerCode: 'FAR-001',
      farmerName: 'Habimana Emmanuel',
      nationalId: '1199080012345678',
      phone: '0788112233',
      bankName: 'BK',
      accountNumber: '4001234567',
      totalLiters: 500,
      grossAmount: 200000,
      ejohezaAmount: 25000,
      otherDeductionsAmount: 5000,
      deductionsAmount: 30000,
      netAmount: 170000,
    },
    {
      farmerId: 102,
      farmerCode: 'FAR-002',
      farmerName: 'Mukamana Claire',
      nationalId: '1199280012345678',
      phone: '0788223344',
      bankName: 'BPR',
      accountNumber: '5001234567',
      totalLiters: 1000,
      grossAmount: 400000,
      ejohezaAmount: 50000,
      otherDeductionsAmount: 10000,
      deductionsAmount: 60000,
      netAmount: 340000,
    },
  ];

  // 1. Individual Collector Excel
  const buf1 = await mccExcelService.generateIndividualCollectorExcel({
    org: sampleOrg,
    period: { startDate: '2026-11-01', endDate: '2026-11-15' },
    collector: sampleCollector,
    milkEntries: [
      { recordDate: '2026-11-01', morningLiters: 50, eveningLiters: 50, rejectedLiters: 0, totalLiters: 100, pricePerLiter: 420, grossAmount: 42000, status: 'valid' },
    ],
  });
  assert.ok(Buffer.isBuffer(buf1) && buf1.length > 1000);
  const wb1 = XLSX.read(buf1, { type: 'buffer' });
  assert.ok(wb1.SheetNames.includes('Collector Report'));
  const data1 = XLSX.utils.sheet_to_json(wb1.Sheets['Collector Report'], { header: 1 });
  const text1 = JSON.stringify(data1);
  assert.ok(text1.includes('Kwizera Pierre'));
  assert.ok(text1.includes('75000')); // Ejoheza

  // 2. Consolidated Collector Payroll Excel
  const buf2 = await mccExcelService.generateConsolidatedCollectorExcel({
    org: sampleOrg,
    period: { startDate: '2026-11-01', endDate: '2026-11-15' },
    collectors: [sampleCollector],
  });
  assert.ok(Buffer.isBuffer(buf2) && buf2.length > 1000);
  const wb2 = XLSX.read(buf2, { type: 'buffer' });
  assert.ok(wb2.SheetNames.includes('Consolidated Payroll'));
  const text2 = JSON.stringify(XLSX.utils.sheet_to_json(wb2.Sheets['Consolidated Payroll'], { header: 1 }));
  assert.ok(text2.includes('PAYROLL Y\'ABACUNDA BOSE'));
  assert.ok(text2.includes('75000')); // Ejoheza

  // 3. Collector Report with Grouped Farmers Excel
  const buf3 = await mccExcelService.generateCollectorGroupedFarmersExcel({
    org: sampleOrg,
    period: { startDate: '2026-11-01', endDate: '2026-11-15' },
    collector: sampleCollector,
    farmers: sampleFarmers,
  });
  assert.ok(Buffer.isBuffer(buf3) && buf3.length > 1000);
  const wb3 = XLSX.read(buf3, { type: 'buffer' });
  assert.ok(wb3.SheetNames.includes('Grouped Collector Report'));
  const text3 = JSON.stringify(XLSX.utils.sheet_to_json(wb3.Sheets['Grouped Collector Report'], { header: 1 }));
  assert.ok(text3.includes('Habimana Emmanuel'));
  assert.ok(text3.includes('Mukamana Claire'));
  assert.ok(text3.includes('Kwizera Pierre')); // Collector included in grouped report
  assert.ok(text3.includes('75000')); // Collector Ejoheza
  assert.ok(text3.includes('25000')); // Farmer 101 Ejoheza
  assert.ok(text3.includes('50000')); // Farmer 102 Ejoheza

  // 4. 15-Day Summary Excel
  const buf4 = await mccExcelService.generate15DaySummaryExcel({
    org: sampleOrg,
    period: { startDate: '2026-11-01', endDate: '2026-11-15' },
    summary: {
      status: 'Approved',
      totalMorningVolume: 800,
      totalEveningVolume: 700,
      totalRejectedVolume: 0,
      totalVolume: 1500,
      totalGross: 630000,
      totalEjoheza: 75000,
      totalOtherDeductions: 25000,
      totalDeductions: 100000,
      totalNet: 530000,
      totalPaid: 500000,
      outstandingBalance: 30000,
      collectors: [sampleCollector],
    },
  });
  assert.ok(Buffer.isBuffer(buf4) && buf4.length > 1000);
  const wb4 = XLSX.read(buf4, { type: 'buffer' });
  assert.ok(wb4.SheetNames.includes('15-Day Summary'));

  // 5. Monthly Summary Excel
  const buf5 = await mccExcelService.generateMonthlySummaryExcel({
    org: sampleOrg,
    year: 2026,
    month: 11,
    monthly: {
      totalVolume: 3000,
      totalGross: 1260000,
      totalEjoheza: 150000,
      totalOtherDeductions: 50000,
      totalDeductions: 200000,
      totalNet: 1060000,
      totalPaid: 1000000,
      outstandingBalance: 60000,
      period1: { totalVolume: 1500, totalNet: 530000 },
      period2: { totalVolume: 1500, totalNet: 530000 },
      collectors: [sampleCollector],
      farmers: sampleFarmers,
    },
  });
  assert.ok(Buffer.isBuffer(buf5) && buf5.length > 1000);
  const wb5 = XLSX.read(buf5, { type: 'buffer' });
  assert.ok(wb5.SheetNames.includes('Monthly Consolidation'));
  assert.ok(wb5.SheetNames.includes('Monthly Beneficiaries'));
});

test('MCC Account Privacy & Generic Product Language: Strict exclusion of company references & comparisons', async () => {
  const mccDir = path.join(process.cwd(), 'components', 'mcc');
  const files = fs.readdirSync(mccDir);
  const forbiddenPatterns = [
    /\bBlessed\s+Dairies\b/i,
    /\bLakib\b/i,
    /\bKABIR\b/i,
    /\bBlessed\b/i,
    /\bSACCO\b/i,
  ];

  for (const file of files) {
    if (!file.endsWith('.tsx') && !file.endsWith('.ts')) continue;
    const content = fs.readFileSync(path.join(mccDir, file), 'utf8');

    for (const pattern of forbiddenPatterns) {
      assert.ok(
        !pattern.test(content),
        `MCC file ${file} must not contain forbidden reference matching ${pattern}`
      );
    }
  }

  // Ensure generic terminology is present in settings
  const settingsContent = fs.readFileSync(path.join(mccDir, 'mcc-settings.tsx'), 'utf8');
  assert.ok(settingsContent.includes('Collector-Only Accounting'), 'Settings must use neutral Collector-Only Accounting title');
  assert.ok(settingsContent.includes('Collector and Farmer Accounting'), 'Settings must use neutral Collector and Farmer Accounting title');
  assert.ok(settingsContent.includes('The collector prepares and manages their own farmer reports.'), 'Settings must describe collector-managed farmer reports for Mode A');
  assert.ok(settingsContent.includes('The MCC Manager prepares the eligible farmer schedule.'), 'Settings must describe the MCC-managed register and two approvals for Mode B');
});

test('MCC Bulk Import: CSV auto-mapping and column normalization', async () => {
  const csvData = [
    'Amazina,Kode,Telefoni,Indangamuntu,Banki,Konti,Umucunda',
    'Kamanzi Eric,FAR-101,0788123456,1199080012345678,BK,1000123456,COL-001',
    'Mukamana Marie,FAR-102,0722123456,,BPR,2000123456,COL-002',
  ].join('\n');

  const parsed = await mccImportService.parseFile({
    buffer: Buffer.from(csvData, 'utf-8'),
    filename: 'farmers.csv',
  });

  assert.equal(parsed.detectedType, 'csv');
  assert.equal(parsed.totalRows, 2);
  assert.equal(parsed.rows[0].name, 'Kamanzi Eric');
  assert.equal(parsed.rows[0].code, 'FAR-101');
  assert.equal(parsed.rows[0].phone, '0788123456');
  assert.equal(parsed.rows[0].nationalId, '1199080012345678');
  assert.equal(parsed.rows[0].bankName, 'BK');
  assert.equal(parsed.rows[0].accountNumber, '1000123456');
  assert.equal(parsed.rows[0].collector, 'COL-001');

  assert.equal(parsed.rows[1].name, 'Mukamana Marie');
  assert.equal(parsed.rows[1].code, 'FAR-102');
  assert.equal(parsed.rows[1].phone, '0722123456');
  assert.equal(parsed.rows[1].collector, 'COL-002');
});

test('MCC Bulk Import: Excel (.xlsx) parsing and header mapping', async () => {
  const XLSX = require('xlsx');
  const wsData = [
    ['Farmer Name', 'Farmer Code', 'Phone Number', 'Collector'],
    ['Bizimana Jean', 'FAR-201', '0788999888', 'COL-001'],
    ['Uwera Claudine', 'FAR-202', '0733444555', 'COL-001'],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  XLSX.utils.book_append_sheet(wb, ws, 'Farmers');
  const excelBuffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  const parsedExcel = await mccImportService.parseFile({
    buffer: excelBuffer,
    filename: 'farmers.xlsx',
  });

  assert.equal(parsedExcel.detectedType, 'excel');
  assert.equal(parsedExcel.totalRows, 2);
  assert.equal(parsedExcel.rows[0].name, 'Bizimana Jean');
  assert.equal(parsedExcel.rows[0].code, 'FAR-201');
  assert.equal(parsedExcel.rows[1].name, 'Uwera Claudine');
  assert.equal(parsedExcel.rows[1].code, 'FAR-202');
});

test('MCC Bulk Import: PDF parsing and scanned fallback error', async () => {
  const PDFDocument = require('pdfkit');

  // 1. Text-based PDF
  const textPdfBuf = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 30 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.fontSize(10);
    doc.text('Name       Code     Phone        Collector');
    doc.text('Gasana Paul FAR-301 0788111222 COL-001');
    doc.text('Mukeshimana FAR-302 0788333444 COL-001');
    doc.end();
  });

  const parsedPdf = await mccImportService.parseFile({
    buffer: textPdfBuf,
    filename: 'farmers_table.pdf',
  });
  assert.equal(parsedPdf.detectedType, 'pdf');
  assert.ok(parsedPdf.totalRows >= 1);

  // 2. Empty / Scanned-like PDF without selectable text
  const emptyPdfBuf = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 30 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    // No text emitted, only an empty page
    doc.end();
  });

  await assert.rejects(
    () => mccImportService.parseFile({ buffer: emptyPdfBuf, filename: 'scanned_doc.pdf' }),
    (err) => err.message.toLowerCase().includes('text') || err.message.toLowerCase().includes('pdf') || err.message.toLowerCase().includes('scanned')
  );
});

test('MCC Bulk Validation: Farmers duplicate checks, code collisions, phone formatting, collector resolution', () => {
  const sampleCollectors = [
    { id: 1, name: 'Jean Paul', collectorCode: 'COL-001' },
    { id: 2, name: 'Marie Claire', collectorCode: 'COL-002' },
  ];
  const existingFarmers = [
    { id: 10, mccCollectorId: 1, name: 'Kamanzi Eric', farmerCode: 'FAR-001' },
  ];

  const candidateFarmers = [
    // 1. Valid farmer resolving collector by code
    { name: 'Ndayisaba John', code: 'FAR-101', phone: '0788111222', collector: 'COL-001' },
    // 2. Valid farmer resolving collector by default
    { name: 'Mugisha Patrick', code: 'FAR-102', phone: '0788333444' },
    // 3. Code collision with existing DB farmer
    { name: 'Habimana Bosco', code: 'FAR-001', collector: 'COL-002' },
    // 4. Batch duplicate code (repeating FAR-101)
    { name: 'Nyirahabimana', code: 'FAR-101', collector: 'COL-001' },
    // 5. Existing farmer name under same collector (warning)
    { name: 'Kamanzi Eric', code: 'FAR-105', collector: 'COL-001' },
    // 6. Missing name (error)
    { name: '', code: 'FAR-106', collector: 'COL-001' },
    // 7. Missing collector and no default (error)
    { name: 'Uwimana Alice', code: 'FAR-107' },
  ];

  // Run validation with defaultCollectorId = 2
  const resultWithDefault = mccImportService.validateFarmers({
    farmers: candidateFarmers,
    collectors: sampleCollectors,
    existingFarmers,
    defaultCollectorId: 2,
  });

  assert.equal(resultWithDefault.total, candidateFarmers.length);

  // Row 1: valid, assigned to collector 1
  assert.equal(resultWithDefault.rows[0].isValid, true);
  assert.equal(resultWithDefault.rows[0].mccCollectorId, 1);

  // Row 2: valid, assigned to default collector 2
  assert.equal(resultWithDefault.rows[1].isValid, true);
  assert.equal(resultWithDefault.rows[1].mccCollectorId, 2);

  // Row 3: code collision with existing DB farmer
  assert.equal(resultWithDefault.rows[2].isValid, false);
  assert.ok(resultWithDefault.rows[2].errors.some((e) => e.includes('FAR-001')));

  // Row 4: batch code collision with Row 1
  assert.equal(resultWithDefault.rows[3].isValid, false);
  assert.ok(resultWithDefault.rows[3].errors.some((e) => e.includes('FAR-101')));

  // Row 5: name duplicate under same collector (marked as warning / isDuplicate)
  assert.equal(resultWithDefault.rows[4].isDuplicate, true);

  // Row 6: missing name
  assert.equal(resultWithDefault.rows[5].isValid, false);
  assert.ok(resultWithDefault.rows[5].errors.some((e) => e.toLowerCase().includes('name') || e.includes('Izina')));

  // Now run validation WITHOUT defaultCollectorId to verify missing collector error
  const resultNoDefault = mccImportService.validateFarmers({
    farmers: candidateFarmers,
    collectors: sampleCollectors,
    existingFarmers,
    defaultCollectorId: null,
  });

  // Row 7 has no collector and no default -> must fail
  assert.equal(resultNoDefault.rows[6].isValid, false);
  assert.ok(resultNoDefault.rows[6].errors.some((e) => e.includes('collector') || e.includes('umucunda')));
});

test('MCC Bulk Validation: Collectors duplicate checks and code collisions', () => {
  const existingCollectors = [
    { id: 1, name: 'Jean Paul', collectorCode: 'COL-001' },
  ];

  const candidateCollectors = [
    // 1. Valid collector
    { name: 'Kagabo Charles', code: 'COL-002', phone: '0788222333' },
    // 2. Code collision with existing collector
    { name: 'Gatete David', code: 'COL-001', phone: '0788444555' },
    // 3. Batch duplicate code
    { name: 'Murenzi Emmanuel', code: 'COL-002', phone: '0788666777' },
    // 4. Missing name
    { name: '', code: 'COL-003' },
    // 5. Missing code -> auto-generated
    { name: 'Tuyisenge Grace', phone: '0788777888' },
  ];

  const result = mccImportService.validateCollectors({
    collectors: candidateCollectors,
    existingCollectors,
  });

  assert.equal(result.total, candidateCollectors.length);

  // Row 1: valid
  assert.equal(result.rows[0].isValid, true);
  assert.equal(result.rows[0].collectorCode, 'COL-002');

  // Row 2: code collision with existing DB collector
  assert.equal(result.rows[1].isValid, false);
  assert.ok(result.rows[1].errors.some((e) => e.includes('COL-001')));

  // Row 3: batch duplicate code
  assert.equal(result.rows[2].isValid, false);
  assert.ok(result.rows[2].errors.some((e) => e.includes('COL-002')));

  // Row 4: missing name
  assert.equal(result.rows[3].isValid, false);

  // Row 5: missing code was auto-generated
  assert.equal(result.rows[4].isValid, true);
  assert.ok(result.rows[4].collectorCode.startsWith('COL-'));
});

test('MCC Service: batchRecordDailyMilk handles rapid spreadsheet updates, audit logging, and duplicate prevention', async () => {
  const mockDbRecords = [
    {
      id: 501,
      ownerUserId: 10,
      mccCollectorId: 1,
      mccFarmerId: 101,
      recordDate: '2026-11-25',
      morningLiters: 15.0,
      eveningLiters: 10.0,
      totalLiters: 25.0,
      pricePerLiter: 400,
      additionalRate: 0,
      status: 'valid',
      notes: null,
    },
  ];

  const auditLogs = [];

  const mockRepo = {
    query: async (sql, params) => {
      // Handle existing records query
      if (sql.includes('SELECT m.id') && sql.includes('FROM public.mcc_daily_milk_records m')) {
        const rows = mockDbRecords.filter(
          (r) => r.ownerUserId === params[0] && r.mccCollectorId === params[1] && r.recordDate === params[2]
        );
        return { rows };
      }
      return { rows: [] };
    },
    async updateDailyMilk(ownerUserId, id, data) {
      const rec = mockDbRecords.find((r) => r.id === id);
      rec.morningLiters = data.morningLiters;
      rec.eveningLiters = data.eveningLiters;
      rec.totalLiters = Number((data.morningLiters + data.eveningLiters).toFixed(2));
      rec.pricePerLiter = data.pricePerLiter;
      rec.additionalRate = data.additionalRate;
      rec.notes = data.notes;
      return { ...rec };
    },
    async recordDailyMilk(ownerUserId, data) {
      const newRec = {
        id: mockDbRecords.length + 501,
        ownerUserId,
        mccCollectorId: data.mccCollectorId,
        mccFarmerId: data.mccFarmerId,
        recordDate: data.recordDate,
        morningLiters: data.morningLiters,
        eveningLiters: data.eveningLiters,
        totalLiters: Number((data.morningLiters + data.eveningLiters).toFixed(2)),
        pricePerLiter: data.pricePerLiter,
        additionalRate: data.additionalRate,
        status: 'valid',
        notes: data.notes,
      };
      mockDbRecords.push(newRec);
      return newRec;
    },
    async recordAudit(ownerUserId, actorId, data) {
      auditLogs.push({ ownerUserId, actorId, ...data });
    },
  };

  // Run batch recording
  const mccRepo = require('../lib/repositories/mccRepository.js');
  // Bind repository methods
  const boundBatch = mccRepo.batchRecordDailyMilk.bind(mockRepo);

  const batchResult = await boundBatch(10, 10, {
    recordDate: '2026-11-25',
    collectorId: 1,
    records: [
      // 1. Correction to existing record 501: morning changed 15.0 -> 20.0
      {
        mccFarmerId: 101,
        morningLiters: 20.0,
        eveningLiters: 10.0,
        pricePerLiter: 400,
        additionalRate: 0,
        reason: 'Farmer brought additional morning milk',
      },
      // 2. New delivery for farmer 102
      {
        mccFarmerId: 102,
        morningLiters: 30.0,
        eveningLiters: 15.0,
        pricePerLiter: 400,
        additionalRate: 0,
      },
    ],
  });

  // Check saved / updated counts
  assert.equal(batchResult.updated.length, 1);
  assert.equal(batchResult.saved.length, 1);

  // Check audit log was created for both corrected and created records
  assert.equal(auditLogs.length, 2);
  assert.equal(auditLogs[0].action, 'CORRECTED');
  assert.equal(auditLogs[0].entityId, 501);
  assert.equal(auditLogs[0].reason, 'Farmer brought additional morning milk');
  assert.equal(Number(auditLogs[0].previousData.morningLiters), 15.0);
  assert.equal(Number(auditLogs[0].newData.morningLiters), 20.0);

  assert.equal(auditLogs[1].action, 'CREATED');
  assert.equal(auditLogs[1].reason, 'Batch spreadsheet intake');

  // Check new record created in DB
  const rec102 = mockDbRecords.find((r) => r.mccFarmerId === 102);
  assert.ok(rec102);
  assert.equal(rec102.totalLiters, 45.0);
});

test('MCC Ukwezi Reporting: 20 collectors, 150 farmers, individual & overall PDF/Excel documents with pagination & continuation', async () => {
  // 1. Mock 20 collectors
  const mockCollectors = [];
  for (let c = 1; c <= 20; c++) {
    mockCollectors.push({
      id: c,
      collectorCode: `COL-${String(c).padStart(3, '0')}`,
      name: `Collector ${c} Rugamba`,
      phone: `0788100${String(c).padStart(3, '0')}`,
      nationalId: `11990800123450${String(c).padStart(2, '0')}`,
      bankName: c % 2 === 0 ? 'BK' : 'BPR',
      accountNumber: `4001234567${String(c).padStart(2, '0')}`,
      customPricePerLiter: 380 + (c % 5) * 5,
      customAdditionalRate: 5,
    });
  }

  // 2. Mock 150 farmers assigned evenly across the 20 collectors
  const mockFarmers = [];
  for (let f = 1; f <= 150; f++) {
    const assignedCol = mockCollectors[(f - 1) % 20];
    mockFarmers.push({
      id: 100 + f,
      farmerCode: `FAR-${String(f).padStart(3, '0')}`,
      name: `Farmer ${f} Nkurunziza`,
      phone: `0788200${String(f).padStart(3, '0')}`,
      nationalId: `11985800123450${String(f).padStart(2, '0')}`,
      bankName: 'BK',
      accountNumber: `000123456${String(f).padStart(3, '0')}`,
      mccCollectorId: assignedCol.id,
      collectorName: assignedCol.name,
    });
  }

  // 3. Mock valid milk records for each farmer (10L morning + 5L evening = 15L daily)
  const mockMilkRecords = [];
  mockFarmers.forEach((farmer) => {
    mockMilkRecords.push({
      id: 1000 + farmer.id,
      mccCollectorId: farmer.mccCollectorId,
      mccFarmerId: farmer.id,
      recordDate: '2026-11-05',
      morningLiters: 10.0,
      eveningLiters: 5.0,
      totalLiters: 15.0,
      status: 'valid',
    });
  });

  // Also collector-level milk records (representing the aggregated collector milk delivered to the MCC tank)
  mockCollectors.forEach((collector) => {
    const assigned = mockFarmers.filter((f) => f.mccCollectorId === collector.id);
    const totalAssignedLitres = assigned.length * 15.0;
    mockMilkRecords.push({
      id: 5000 + collector.id,
      mccCollectorId: collector.id,
      mccFarmerId: null, // Collector intake
      recordDate: '2026-11-05',
      morningLiters: totalAssignedLitres * (2 / 3),
      eveningLiters: totalAssignedLitres * (1 / 3),
      totalLiters: totalAssignedLitres,
      status: 'valid',
    });
  });

  const mockRepo = {
    getSettings: async () => ({
      accountingMode: 'MODE_B',
      farmerAccountingEnabled: true,
      baseMilkPrice: 400,
      additionalRate: 0,
    }),
    listCollectors: async () => mockCollectors,
    listFarmers: async () => ({ data: mockFarmers }),
    listDailyMilk: async () => mockMilkRecords,
    listFinancials: async () => [
      // Sample operational deductions
      { mccCollectorId: 1, amount: 2500, category: 'Transport' },
      { mccFarmerId: 101, amount: 1000, category: 'Dawa' },
    ],
    getCollectorById: async (_, id) => mockCollectors.find((c) => c.id === Number(id)),
  };

  // 4. Calculate period data with full farmer inclusion
  const periodData = await mccService.calculatePeriodData({
    ownerUserId: 42,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    includeFarmers: true,
    repository: mockRepo,
  });

  // Verify counts
  assert.equal(periodData.collectors.length, 20);
  assert.equal(periodData.farmers.length, 150);

  // Total farmer volume: 150 farmers * 15.0 L = 2250.0 L
  assert.equal(periodData.totalFarmerVolume, 2250.0);

  // Verify each collector has assigned farmers count populated
  periodData.collectors.forEach((col) => {
    const expectedFarmers = mockFarmers.filter((f) => f.mccCollectorId === col.collectorId).length;
    assert.equal(col.assignedFarmersCount, expectedFarmers);
    assert.ok(col.assignedFarmersCount >= 7); // 150 / 20 = 7.5
  });

  // Verify Ejoheza rate is strictly 50 RWF/L independently calculated for collectors and farmers
  periodData.collectors.forEach((col) => {
    assert.equal(col.ejohezaRate, 50);
    assert.equal(col.ejohezaAmount, col.totalLiters * 50);
  });
  periodData.farmers.forEach((farmer) => {
    assert.equal(farmer.ejohezaRate, 50);
    assert.equal(farmer.ejohezaAmount, farmer.totalLiters * 50);
  });

  // 5. Test Overall Collectors PDF document generation (A4 landscape with continuation)
  const overallPdfBuffer = await mccPdfService.renderOverallCollectorsReport({
    org: periodData.settings,
    period: periodData,
    collectors: periodData.collectors,
    farmers: periodData.farmers,
  });

  assert.ok(Buffer.isBuffer(overallPdfBuffer));
  assert.equal(overallPdfBuffer.subarray(0, 4).toString(), '%PDF');
  assert.ok(overallPdfBuffer.length > 50000, `Overall PDF buffer size ${overallPdfBuffer.length} should exceed 50KB for 20 collectors + 150 farmers`);

  // 6. Test Individual Collector Ukwezi PDF document generation
  const col1 = periodData.collectors[0];
  const col1Farmers = periodData.farmers.filter((f) => f.collectorId === col1.collectorId);
  const indPdfBuffer = await mccPdfService.renderIndividualCollectorUkweziReport({
    org: periodData.settings,
    period: periodData,
    collector: col1,
    milkEntries: mockMilkRecords.filter((m) => m.mccCollectorId === col1.collectorId),
    farmers: col1Farmers,
  });

  assert.ok(Buffer.isBuffer(indPdfBuffer));
  assert.equal(indPdfBuffer.subarray(0, 4).toString(), '%PDF');
  assert.ok(indPdfBuffer.length > 15000);

  // 7. Test Overall Collectors Excel document generation
  const overallExcelBuffer = await mccExcelService.generateOverallCollectorsExcel({
    org: periodData.settings,
    period: periodData,
    collectors: periodData.collectors,
    farmers: periodData.farmers,
  });

  assert.ok(Buffer.isBuffer(overallExcelBuffer));
  assert.equal(overallExcelBuffer.subarray(0, 2).toString(), 'PK'); // Valid XLSX ZIP archive
  assert.ok(overallExcelBuffer.length > 15000);

  // 8. Test Individual Collector Excel document generation
  const indExcelBuffer = await mccExcelService.generateIndividualCollectorExcel({
    org: periodData.settings,
    period: periodData,
    collector: col1,
    milkEntries: mockMilkRecords.filter((m) => m.mccCollectorId === col1.collectorId),
    farmers: col1Farmers,
  });

  assert.ok(Buffer.isBuffer(indExcelBuffer));
  assert.equal(indExcelBuffer.subarray(0, 2).toString(), 'PK');
  assert.ok(indExcelBuffer.length > 10000);
});
