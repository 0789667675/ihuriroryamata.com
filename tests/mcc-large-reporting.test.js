const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const xlsx = require('xlsx');

const mccService = require('../lib/services/mcc-service');
const mccPdfService = require('../lib/services/mcc-pdf-service');
const mccExcelService = require('../lib/services/mcc-excel-service');

const artifactDir = path.join(__dirname, 'fixtures');
if (!fs.existsSync(artifactDir)) fs.mkdirSync(artifactDir, { recursive: true });

/**
 * Generate a realistic large MCC dataset:
 * - 25 Collectors
 * - 177 Farmers total assigned across collectors (varying counts: 35, 25, 18, 15, 12, 10, 8, 4, 2, 0)
 * - 5 collectors have 0 farmers
 * - Daily milk delivery records for each collector and farmer
 * - Independent deductions for collectors and farmers
 */
function createLargeMccDataset() {
  const collectorsConfig = [
    { id: 1, code: 'COL-001', name: 'Mugabo Emmanuel', farmerCount: 35, customPrice: 420, addRate: 20 },
    { id: 2, code: 'COL-002', name: 'Uwimana Christine', farmerCount: 25, customPrice: 410, addRate: 15 },
    { id: 3, code: 'COL-003', name: 'Habimana Jean Paul', farmerCount: 18, customPrice: null, addRate: null },
    { id: 4, code: 'COL-004', name: 'Mukamana Beatrice', farmerCount: 15, customPrice: 405, addRate: 10 },
    { id: 5, code: 'COL-005', name: 'Nshimiyimana Eric', farmerCount: 12, customPrice: null, addRate: null },
    { id: 6, code: 'COL-006', name: 'Nyirahabimana Vestine', farmerCount: 10, customPrice: 400, addRate: 25 },
    { id: 7, code: 'COL-007', name: 'Bizimana Alphonse', farmerCount: 8, customPrice: null, addRate: null },
    { id: 8, code: 'COL-008', name: 'Gakuba Alexis', farmerCount: 8, customPrice: null, addRate: null },
    { id: 9, code: 'COL-009', name: 'Kagabo Charles', farmerCount: 8, customPrice: null, addRate: null },
    { id: 10, code: 'COL-010', name: 'Mukarugwiza Claudine', farmerCount: 8, customPrice: null, addRate: null },
    { id: 11, code: 'COL-011', name: 'Nsengimana Pierre', farmerCount: 4, customPrice: null, addRate: null },
    { id: 12, code: 'COL-012', name: 'Tuyisenge Diane', farmerCount: 4, customPrice: null, addRate: null },
    { id: 13, code: 'COL-013', name: 'Kayitesi Marie', farmerCount: 4, customPrice: null, addRate: null },
    { id: 14, code: 'COL-014', name: 'Ndayisaba Fidele', farmerCount: 4, customPrice: null, addRate: null },
    { id: 15, code: 'COL-015', name: 'Mutesi Francine', farmerCount: 4, customPrice: null, addRate: null },
    { id: 16, code: 'COL-016', name: 'Hakizimana Daniel', farmerCount: 2, customPrice: null, addRate: null },
    { id: 17, code: 'COL-017', name: 'Ingabire Alice', farmerCount: 2, customPrice: null, addRate: null },
    { id: 18, code: 'COL-018', name: 'Kamanzi Patrick', farmerCount: 2, customPrice: null, addRate: null },
    { id: 19, code: 'COL-019', name: 'Uwera Chantal', farmerCount: 2, customPrice: null, addRate: null },
    { id: 20, code: 'COL-020', name: 'Ruzindana Innocent', farmerCount: 2, customPrice: null, addRate: null },
    { id: 21, code: 'COL-021', name: 'Dormant Collector One', farmerCount: 0, customPrice: null, addRate: null },
    { id: 22, code: 'COL-022', name: 'Direct Bulk Deliverer', farmerCount: 0, customPrice: 430, addRate: 0 },
    { id: 23, code: 'COL-023', name: 'Cooperative Direct Route', farmerCount: 0, customPrice: null, addRate: null },
    { id: 24, code: 'COL-024', name: 'Seasonal Collector A', farmerCount: 0, customPrice: null, addRate: null },
    { id: 25, code: 'COL-025', name: 'Seasonal Collector B', farmerCount: 0, customPrice: null, addRate: null },
  ];

  const collectors = collectorsConfig.map((c) => ({
    id: c.id,
    collectorCode: c.code,
    name: c.name,
    nationalId: `1198580000000${String(c.id).padStart(3, '0')}`,
    phone: `0788${String(100000 + c.id).slice(1)}`,
    bankName: c.id % 2 === 0 ? 'Bank of Kigali' : 'Cogebanque',
    accountNumber: `4000100${String(c.id).padStart(5, '0')}`,
    customPricePerLiter: c.customPrice,
    customAdditionalRate: c.addRate,
  }));

  const farmers = [];
  const milkRecords = [];
  const financials = [];

  let farmerSeq = 1000;

  collectorsConfig.forEach((c) => {
    // Generate assigned farmers for this collector
    for (let f = 0; f < c.farmerCount; f++) {
      farmerSeq++;
      const fId = farmerSeq;
      const fCode = `FAR-${String(fId).padStart(5, '0')}`;
      const fName = `Farmer ${fCode} (${c.code})`;

      farmers.push({
        id: fId,
        farmerCode: fCode,
        name: fName,
        nationalId: `1199080000000${String(fId).slice(1)}`,
        phone: `0789${String(200000 + (fId % 10000)).slice(1)}`,
        bankName: fId % 3 === 0 ? 'BPR Bank' : 'Bank of Kigali',
        accountNumber: `0002900${String(fId).padStart(5, '0')}`,
        mccCollectorId: c.id,
        collectorName: c.name,
        collectorCode: c.code,
      });

      // Farmer daily milk records across 5 delivery days
      const days = ['2026-11-01', '2026-11-03', '2026-11-06', '2026-11-10', '2026-11-14'];
      days.forEach((date, dIdx) => {
        const morning = 10 + (f % 5) * 2 + dIdx;
        const evening = 5 + (f % 4);
        milkRecords.push({
          id: milkRecords.length + 1,
          mccCollectorId: c.id,
          mccFarmerId: fId,
          recordDate: date,
          morningLiters: morning,
          eveningLiters: evening,
          totalLiters: morning + evening,
          pricePerLiter: 400,
          additionalRate: 0,
          status: 'valid',
        });
      });

      // Farmer financial deductions (e.g. veterinary, equipment, transport)
      if (f % 3 === 0) {
        financials.push({
          id: financials.length + 1,
          mccCollectorId: c.id,
          mccFarmerId: fId,
          amount: 2500,
          category: 'Veterinary medicine',
          recordDate: '2026-11-05',
        });
      }
      if (f % 5 === 0) {
        financials.push({
          id: financials.length + 1,
          mccCollectorId: c.id,
          mccFarmerId: fId,
          amount: 1500,
          category: 'Milk can deposit',
          recordDate: '2026-11-08',
        });
      }
    }

    // Collector's own bulk milk deliveries across 10 delivery days
    const colDays = [
      '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05',
      '2026-11-06', '2026-11-08', '2026-11-10', '2026-11-12', '2026-11-14',
    ];
    colDays.forEach((date, dIdx) => {
      // Direct collector milk delivery (mccFarmerId: null)
      const morning = 80 + (c.id * 5) + (dIdx * 3);
      const evening = 40 + (c.id * 3) + (dIdx * 2);
      milkRecords.push({
        id: milkRecords.length + 1,
        mccCollectorId: c.id,
        mccFarmerId: null,
        recordDate: date,
        morningLiters: morning,
        eveningLiters: evening,
        totalLiters: morning + evening,
        pricePerLiter: c.customPrice || 400,
        additionalRate: c.addRate || 0,
        status: 'valid',
      });
    });

    // Collector financial deductions (Transport, Equipment, Loan)
    if (c.id <= 15) {
      financials.push({
        id: financials.length + 1,
        mccCollectorId: c.id,
        mccFarmerId: null,
        amount: 8000 + (c.id * 500),
        category: 'Vehicle Transport maintenance',
        recordDate: '2026-11-07',
      });
    }
  });

  const mockRepo = {
    async getSettings() {
      return {
        accountingMode: 'MODE_A',
        farmerAccountingEnabled: false,
        baseMilkPrice: 400,
        additionalRate: 0,
        organizationName: 'Koperative y’Aborozi ba Kijyambere ya Nyanza (MCC)',
        contactPhone: '+250 788 123 456',
        contactEmail: 'nyanza.mcc@ihuriroryamata.com',
      };
    },
    async listCollectors() {
      return collectors;
    },
    async getCollectorById(ownerUserId, id) {
      return collectors.find((c) => c.id === Number(id)) || null;
    },
    async listDailyMilk(ownerUserId, filter = {}) {
      let filtered = milkRecords;
      if (filter.collectorId) {
        filtered = filtered.filter((m) => m.mccCollectorId === Number(filter.collectorId));
      }
      if (filter.status) {
        filtered = filtered.filter((m) => m.status === filter.status);
      }
      return filtered;
    },
    async listFinancials(ownerUserId, filter = {}) {
      let filtered = financials;
      if (filter.collectorId) {
        filtered = filtered.filter((f) => f.mccCollectorId === Number(filter.collectorId));
      }
      if (filter.farmerId) {
        filtered = filtered.filter((f) => f.mccFarmerId === Number(filter.farmerId));
      }
      return filtered;
    },
    async listFarmers(ownerUserId, options = {}) {
      return { data: farmers, total: farmers.length, limit: options.limit || 100, offset: options.offset || 0 };
    },
    async getAccountingPeriod() {
      return null;
    },
  };

  return { collectors, farmers, milkRecords, financials, mockRepo };
}

test('MCC Realistic Large Acceptance: 25 Collectors & 177 Farmers calculation and accounting integrity', async () => {
  const { collectors, farmers, mockRepo } = createLargeMccDataset();

  assert.equal(collectors.length, 25, 'Should have exactly 25 collectors');
  assert.equal(farmers.length, 177, 'Should have exactly 177 assigned farmers');

  const periodData = await mccService.calculatePeriodData({
    ownerUserId: 1,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    includeFarmers: true,
    repository: mockRepo,
  });

  // Verify collectors count and farmers count
  assert.equal(periodData.collectors.length, 25);
  assert.equal(periodData.farmers.length, 177);

  // Verify Collector 1 (35 farmers assigned)
  const col1 = periodData.collectors.find((c) => c.collectorId === 1);
  assert.ok(col1);
  assert.equal(col1.assignedFarmersCount, 35);
  assert.ok(col1.totalLiters > 0);
  assert.equal(col1.pricePerLiter, 420);
  assert.equal(col1.additionalRate, 20);
  assert.equal(col1.grossAmount, Number((col1.totalLiters * 440).toFixed(2)));
  assert.equal(col1.ejohezaRate, 50);
  assert.equal(col1.ejohezaAmount, Number((col1.totalLiters * 50).toFixed(2)));
  assert.equal(col1.netAmount, Number((col1.grossAmount - col1.deductionsAmount).toFixed(2)));

  // Verify Collector 21 (0 farmers assigned)
  const col21 = periodData.collectors.find((c) => c.collectorId === 21);
  assert.ok(col21);
  assert.equal(col21.assignedFarmersCount, 0);

  // Verify that farmer deductions are NEVER added to collector payroll
  const col1Financials = await mockRepo.listFinancials(1, { collectorId: 1 });
  const col1DirectFinAmount = col1Financials.filter((f) => !f.mccFarmerId).reduce((s, f) => s + f.amount, 0);
  assert.equal(col1.otherDeductionsAmount, col1DirectFinAmount);

  // Verify that Ejoheza remains 50 RWF/L for every farmer independently
  periodData.farmers.forEach((f) => {
    assert.equal(f.ejohezaRate, 50);
    assert.equal(f.ejohezaAmount, Number((f.totalLiters * 50).toFixed(2)));
    assert.equal(f.grossAmount, Number((f.totalLiters * f.pricePerLiter).toFixed(2)));
    assert.equal(f.netAmount, Number((f.grossAmount - f.deductionsAmount).toFixed(2)));
  });

  // Organization totals integrity (zero double counting)
  const expectedColVolume = periodData.collectors.reduce((s, c) => s + c.totalLiters, 0);
  assert.equal(periodData.totalVolume, Number(expectedColVolume.toFixed(2)));
  const expectedFarmerVolume = periodData.farmers.reduce((s, f) => s + f.totalLiters, 0);
  assert.equal(periodData.totalFarmerVolume, Number(expectedFarmerVolume.toFixed(2)));
});

test('MCC Realistic Large Acceptance: Multi-Page Individual Collector PDF Report generation and verification', async () => {
  const { mockRepo } = createLargeMccDataset();

  // Retrieve Ukwezi report for Collector 1 (has 35 assigned farmers)
  const reportData = await mccService.getIndividualCollectorUkweziReport({
    ownerUserId: 1,
    collectorId: 1,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    repository: mockRepo,
  });

  assert.equal(reportData.collector.collectorCode, 'COL-001');
  assert.equal(reportData.farmers.length, 35);
  assert.equal(reportData.farmerTotals.farmersCount, 35);

  const pdfBuffer = await mccPdfService.renderIndividualCollectorUkweziReport({
    org: reportData.org,
    period: reportData.period,
    collector: reportData.collector,
    milkEntries: reportData.milkEntries,
    farmers: reportData.farmers,
  });

  assert.ok(pdfBuffer instanceof Buffer);
  assert.ok(pdfBuffer.length > 5000);
  assert.ok(pdfBuffer.slice(0, 5).toString().startsWith('%PDF-'));

  // Parse with pdfjs-dist
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const parsed = await pdfjs.getDocument({ data: new Uint8Array(pdfBuffer) }).promise;

  // 35 farmers in A4 landscape MUST span at least 2 pages
  assert.ok(parsed.numPages >= 2, `Expected at least 2 pages for 35 farmers, got ${parsed.numPages}`);

  // Page 1 inspection
  const page1 = await parsed.getPage(1);
  const text1 = await page1.getTextContent();
  const strings1 = text1.items.map((i) => i.str).join(' ');
  assert.ok(strings1.includes("RAPORO Y'UMUCUNDA N'ABOROZI"), 'Page 1 must have report title');
  assert.ok(strings1.includes('MUGABO EMMANUEL (COL-001)'), 'Page 1 must have collector profile');
  assert.ok(strings1.includes("AMATA Y'UMUCUNDA"), 'Page 1 must have collector milk KPI');
  assert.ok(strings1.includes('EJOHEZA (50 RWF/L)'), 'Page 1 must have Ejoheza KPI');
  assert.ok(strings1.includes(`Ipaji 1 kuri ${parsed.numPages}`), 'Page 1 must have two-pass page numbering');

  // Page 2 inspection (Continuation page)
  const page2 = await parsed.getPage(2);
  const text2 = await page2.getTextContent();
  const strings2 = text2.items.map((i) => i.str).join(' ');
  assert.ok(strings2.includes('KOMEZA') || strings2.includes('CONTINUED'), 'Page 2 must have continuation marker');
  assert.ok(strings2.includes('COL-001'), 'Page 2 must have collector code identification');
  assert.ok(strings2.includes(`Ipaji 2 kuri ${parsed.numPages}`), 'Page 2 must have page numbering');
  assert.ok(strings2.includes('Umworozi (Farmer Name)'), 'Page 2 must repeat table headers');

  // Last page inspection: Financial Reconciliation banner
  const lastPage = await parsed.getPage(parsed.numPages);
  const lastText = await lastPage.getTextContent();
  const lastStrings = lastText.items.map((i) => i.str).join(' ');
  assert.ok(lastStrings.includes('FINANCIAL RECONCILIATION & INTEGRITY'), 'Last page must have reconciliation banner');
  assert.ok(lastStrings.includes('Umukono w\'Umucunda'), 'Last page must have collector endorsement signature');
  assert.ok(lastStrings.includes('Umuyobozi w\'Ikigo'), 'Last page must have MCC manager signature');

  // Save generated PDF for audit inspection
  const artifactDir = path.join(__dirname, 'fixtures');
  if (!fs.existsSync(artifactDir)) fs.mkdirSync(artifactDir, { recursive: true });
  fs.writeFileSync(path.join(artifactDir, 'individual_collector_report_col001.pdf'), pdfBuffer);
});

test('MCC Realistic Large Acceptance: Multi-Page Overall Consolidated MCC PDF Report generation and verification', async () => {
  const { mockRepo } = createLargeMccDataset();

  const periodData = await mccService.calculatePeriodData({
    ownerUserId: 1,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    includeFarmers: true,
    repository: mockRepo,
  });

  const pdfBuffer = await mccPdfService.renderOverallCollectorsReport({
    org: {
      name: 'Koperative y’Aborozi ba Kijyambere ya Nyanza (MCC)',
      code: 'MCC-NYANZA',
      phone: '+250 788 123 456',
      email: 'nyanza.mcc@ihuriroryamata.com',
      address: 'Nyanza District, Southern Province, Rwanda',
    },
    period: {
      periodType: 'first-half',
      year: 2026,
      month: 11,
      label: 'Icyiciro cya 1 (1–15 Ugushyingo 2026)',
    },
    collectors: periodData.collectors,
    farmers: periodData.farmers,
  });

  assert.ok(pdfBuffer instanceof Buffer);
  assert.ok(pdfBuffer.length > 20000, 'Consolidated multi-page PDF must be substantial');

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const parsed = await pdfjs.getDocument({ data: new Uint8Array(pdfBuffer) }).promise;

  // 25 collectors + 177 farmers MUST span at least 6 pages
  assert.ok(parsed.numPages >= 6, `Expected at least 6 pages for 25 collectors & 177 farmers, got ${parsed.numPages}`);

  // Page 1: MCC Heading, Overall KPIs & Overview Table
  const page1 = await parsed.getPage(1);
  const text1 = await page1.getTextContent();
  const strings1 = text1.items.map((i) => i.str).join(' ');
  assert.ok(strings1.includes("RAPORO RUSANGE Y'IKIGO CY'IKUSANYIRIZO"), 'Page 1 must have consolidated report heading');
  assert.ok(strings1.includes('AMATA YOSE (L)'), 'Page 1 must have overall total milk volume KPI');
  assert.ok(strings1.includes('25 / 177'), 'Page 1 must display exact active collectors / farmers count');
  assert.ok(strings1.includes("INCAMAKE Y'ABACUNDA BOSE"), 'Page 1 must have overall collectors summary roster');
  assert.ok(strings1.includes(`Ipaji 1 kuri ${parsed.numPages}`) || strings1.includes('Ipaji 1 kuri'), `Page 1 must have two-pass page numbering: got ${strings1.slice(-200)}`);

  // Verify collector section pages contain distinct collector headers
  let foundCol001 = false;
  let foundCol002 = false;
  let foundContinuationHeader = false;

  for (let p = 2; p <= Math.min(5, parsed.numPages); p++) {
    const page = await parsed.getPage(p);
    const text = await page.getTextContent();
    const str = text.items.map((i) => i.str).join(' ');
    if (str.includes('COL-001')) foundCol001 = true;
    if (str.includes('COL-002')) foundCol002 = true;
    if (str.includes('KOMEZA') || str.includes('CONTINUED')) foundContinuationHeader = true;
  }

  assert.ok(foundCol001, 'Must include distinct section for COL-001');
  assert.ok(foundCol002, 'Must include distinct section for COL-002');
  assert.ok(foundContinuationHeader, 'Must include continuation headers with collector identification');

  // Save generated PDF for audit inspection
  const artifactDir = path.join(__dirname, 'fixtures');
  fs.writeFileSync(path.join(artifactDir, 'overall_collectors_report.pdf'), pdfBuffer);
});

test('MCC Realistic Large Acceptance: Individual Collector Excel Workbook reconciliation with PDF figures', async () => {
  const { mockRepo } = createLargeMccDataset();

  const reportData = await mccService.getIndividualCollectorUkweziReport({
    ownerUserId: 1,
    collectorId: 1,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    repository: mockRepo,
  });

  const excelBuffer = await mccExcelService.generateIndividualCollectorExcel({
    org: reportData.org,
    period: reportData.period,
    collector: reportData.collector,
    milkEntries: reportData.milkEntries,
    farmers: reportData.farmers,
  });

  assert.ok(excelBuffer instanceof Buffer);
  assert.ok(excelBuffer.length > 2000);

  // Parse Excel workbook
  const workbook = xlsx.read(excelBuffer, { type: 'buffer' });
  assert.ok(workbook.SheetNames.includes('Collector Report') || workbook.SheetNames.includes('Collector Summary'));
  assert.ok(workbook.SheetNames.includes('Assigned Farmers'));

  // Verify Assigned Farmers worksheet
  const farmersSheet = workbook.Sheets['Assigned Farmers'];
  const farmersRows = xlsx.utils.sheet_to_json(farmersSheet, { range: 4 });
  const actualFarmers = farmersRows.filter((r) => typeof r['No'] === 'number');
  assert.equal(actualFarmers.length, 35, 'Assigned Farmers worksheet must contain all 35 farmers');

  // Reconcile figures between Excel and report data
  const colSheet = workbook.Sheets[workbook.SheetNames[0]];
  const colText = JSON.stringify(xlsx.utils.sheet_to_json(colSheet));
  assert.ok(colText.includes('COL-001'), 'Collector worksheet must include collector code');
  assert.ok(colText.includes(String(reportData.collector.grossAmount)), 'Gross amount in Excel must match exactly');
  assert.ok(colText.includes(String(reportData.collector.ejohezaAmount)), 'Ejoheza in Excel must match exactly');
  assert.ok(colText.includes(String(reportData.collector.netAmount)), 'Net amount in Excel must match exactly');

  // Save generated Excel for audit inspection
  const artifactDir = path.join(__dirname, 'fixtures');
  fs.writeFileSync(path.join(artifactDir, 'individual_collector_report_col001.xlsx'), excelBuffer);
});

test('MCC Realistic Large Acceptance: Overall Consolidated MCC Excel Workbook reconciliation with PDF figures', async () => {
  const { mockRepo } = createLargeMccDataset();

  const periodData = await mccService.calculatePeriodData({
    ownerUserId: 1,
    periodType: 'first-half',
    year: 2026,
    month: 11,
    includeFarmers: true,
    repository: mockRepo,
  });

  const excelBuffer = await mccExcelService.generateOverallCollectorsExcel({
    org: {
      name: 'Koperative y’Aborozi ba Kijyambere ya Nyanza (MCC)',
      code: 'MCC-NYANZA',
      phone: '+250 788 123 456',
      email: 'nyanza.mcc@ihuriroryamata.com',
      address: 'Nyanza District, Southern Province, Rwanda',
    },
    period: {
      periodType: 'first-half',
      year: 2026,
      month: 11,
      label: 'Icyiciro cya 1 (1–15 Ugushyingo 2026)',
    },
    collectors: periodData.collectors,
    farmers: periodData.farmers,
  });

  assert.ok(excelBuffer instanceof Buffer);
  assert.ok(excelBuffer.length > 10000);

  const workbook = xlsx.read(excelBuffer, { type: 'buffer' });
  assert.ok(workbook.SheetNames.includes('MCC Overall Summary'));
  assert.ok(workbook.SheetNames.includes('All Farmers by Collector'));

  // Verify dedicated collector worksheets exist
  assert.ok(workbook.SheetNames.includes('Col_COL-001'));
  assert.ok(workbook.SheetNames.includes('Col_COL-002'));

  // Verify Overall Summary sheet totals
  const summarySheet = workbook.Sheets['MCC Overall Summary'];
  const summaryRows = xlsx.utils.sheet_to_json(summarySheet);
  // Total collector rows in summary sheet = 25 collectors + 1 total row
  assert.ok(summaryRows.length >= 25, 'Summary sheet must list all collectors');

  // Verify All Farmers by Collector sheet has all 177 farmers
  const allFarmersSheet = workbook.Sheets['All Farmers by Collector'];
  const allFarmersRows = xlsx.utils.sheet_to_json(allFarmersSheet, { range: 4 });
  const actualAllFarmers = allFarmersRows.filter((r) => typeof r['No'] === 'number');
  assert.equal(actualAllFarmers.length, 177, 'All Farmers sheet must have all 177 farmers');

  // Verify exact figures reconcile
  const totalVolumeInSheet = actualAllFarmers.reduce((s, r) => s + Number(r['Litiro Zose (Total L)'] || 0), 0);
  assert.equal(Number(totalVolumeInSheet.toFixed(2)), periodData.totalFarmerVolume);

  // Save generated Excel for audit inspection
  const artifactDir = path.join(__dirname, 'fixtures');
  fs.writeFileSync(path.join(artifactDir, 'overall_collectors_report.xlsx'), excelBuffer);
});

module.exports = { createLargeMccDataset };
