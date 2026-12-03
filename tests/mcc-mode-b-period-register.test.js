const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');
const mccService = require('../lib/services/mcc-service');
const mccPdfService = require('../lib/services/mcc-pdf-service');
const mccExcelService = require('../lib/services/mcc-excel-service');
const { calculateFarmerPeriodAmounts } = require('../lib/utils/mcc-farmer-period-accounting');
const { getAccountingDate } = require('../lib/utils/accounting-period');
const { COLLECTOR_TABS, DAIRY_TABS } = require('../lib/workspace-navigation');

const root = process.cwd();

test('Mode B keeps the original schema migration separate from the additive review workflow', () => {
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations/035_mcc_mode_b_period_register.sql'), 'utf8');
  const reviewMigration = fs.readFileSync(path.join(root, 'supabase/migrations/036_mcc_farmer_register_collector_review.sql'), 'utf8');

  assert.match(migration, /mcc_farmer_assignments/);
  assert.match(migration, /effective_start/);
  assert.match(migration, /effective_end/);
  assert.match(migration, /mcc_farmer_period_registers/);
  assert.match(migration, /mcc_farmer_period_register_entries/);
  assert.match(migration, /FOREIGN KEY \(owner_user_id, mcc_collector_id\)/);
  assert.match(migration, /FOREIGN KEY \(owner_user_id, mcc_farmer_id\)/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL .* anon, authenticated/);
  assert.match(migration, /mode_b_activated_at DATE/);
  assert.match(migration, /REVOKE ALL ON SEQUENCE .* FROM PUBLIC, anon, authenticated, service_role/);
  assert.doesNotMatch(migration, /COALESCE\(f\.created_at::date|CURRENT_DATE/);
  assert.doesNotMatch(migration, /IF NOT EXISTS/);
  assert.doesNotMatch(migration, /linked_collector_user_id|submitted_at|collector_confirmed_at/i);
  assert.match(migration, /ON DELETE RESTRICT/);
  assert.match(reviewMigration, /linked_collector_user_id/);
  assert.match(reviewMigration, /collector_assignments/);
  assert.match(reviewMigration, /submitted_at/);
  assert.match(reviewMigration, /collector_confirmed_at/);
  assert.match(reviewMigration, /CollectorConfirmed/);
  assert.match(reviewMigration, /ca\.dairy_user_id = NEW\.owner_user_id/);
  assert.match(reviewMigration, /ca\.revoked_at IS NULL/);
  assert.match(reviewMigration, /BEGIN;[\s\S]*COMMIT;/);
  for (const [table, policy] of [
    ['mcc_farmer_assignments', 'mcc_farmer_assignments_deny'],
    ['mcc_farmer_period_registers', 'mcc_farmer_registers_deny'],
    ['mcc_farmer_period_register_entries', 'mcc_farmer_register_entries_deny'],
  ]) {
    const createIndex = migration.indexOf(`CREATE TABLE public.${table}`);
    const rlsIndex = migration.indexOf(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
    const policyIndex = migration.indexOf(`CREATE POLICY ${policy}`);
    const revokeIndex = migration.indexOf(`REVOKE ALL ON public.${table}`);
    assert.ok(createIndex >= 0 && createIndex < rlsIndex && rlsIndex < policyIndex && policyIndex < revokeIndex);
  }
});

test('Mode B assignments start only at explicit manager activation', () => {
  const repository = fs.readFileSync(path.join(root, 'lib/repositories/mccRepository.js'), 'utf8');

  assert.match(repository, /transaction_timestamp\(\) AT TIME ZONE 'Africa\/Kigali'/);
  assert.match(repository, /if \(activationStartedNow\)/);
  assert.match(repository, /effective_start, effective_end, status, created_by/);
  assert.match(repository, /Farmer assignment cannot start before Mode B activation/);
  assert.match(repository, /ON CONFLICT \(owner_user_id, mcc_farmer_id\)\s+WHERE status = 'active' AND effective_end IS NULL\s+DO NOTHING/);
  assert.match(repository, /Activate the Mode B farmer roster in MCC Settings before adding farmers/);
});

test('Mode B farmer roster changes default to the Kigali accounting date', async () => {
  const expectedDate = getAccountingDate();
  let createdFarmer;
  let updatedFarmer;
  const repository = {
    getCollectorById: async () => ({ id: 7 }),
    getSettings: async () => ({ accountingMode: 'MODE_B', modeBActivatedAt: expectedDate }),
    getFarmerById: async () => ({ id: 42, mccCollectorId: 7, status: 'active' }),
    createFarmer: async (_ownerId, input) => { createdFarmer = input; return { id: 42 }; },
    updateFarmer: async (_ownerId, _farmerId, input) => {
      updatedFarmer = input;
      return { id: 42, mccCollectorId: 7, status: 'active' };
    },
    recordAudit: async () => {},
  };

  await mccService.createFarmer({
    ownerUserId: 99,
    input: { name: 'Example Farmer', mccCollectorId: 7 },
    repository,
  });
  await mccService.updateFarmer({
    ownerUserId: 99,
    id: 42,
    input: { name: 'Example Farmer' },
    repository,
  });

  assert.equal(createdFarmer.effectiveDate, expectedDate);
  assert.equal(updatedFarmer.effectiveDate, expectedDate);
});

test('Mode B refuses to save a farmer without roster activation instead of creating an unassigned farmer', async () => {
  let createCalls = 0;
  await assert.rejects(
    mccService.createFarmer({
      ownerUserId: 99,
      input: { name: 'New Farmer', mccCollectorId: 7 },
      repository: {
        getCollectorById: async (ownerUserId) => ownerUserId === 99 ? { id: 7 } : null,
        getSettings: async () => ({ accountingMode: 'MODE_B', modeBActivatedAt: null }),
        createFarmer: async () => { createCalls += 1; },
      },
    }),
    (error) => error.code === 'MODE_B_ACTIVATION_REQUIRED' && error.statusCode === 409
  );
  assert.equal(createCalls, 0);
});

test('Mode B assignment query uses same-MCC collector and period-overlap bounds', () => {
  const repository = fs.readFileSync(path.join(root, 'lib/repositories/mccRepository.js'), 'utf8');
  const start = repository.indexOf('async listEligibleFarmerAssignments(');
  const end = repository.indexOf('async getFarmerPeriodRegister(', start);
  const query = repository.slice(start, end);

  assert.match(query, /a\.owner_user_id = \$1/);
  assert.match(query, /a\.mcc_collector_id = \$2/);
  assert.match(query, /a\.effective_start <= \$4::date/);
  assert.match(query, /a\.effective_end IS NULL OR a\.effective_end >= \$3::date/);
  assert.match(query, /f\.owner_user_id = \$1/);
});

test('MCC farmer duplicate checks are serialized before persistence and assignment creation is idempotent', () => {
  const repository = fs.readFileSync(path.join(root, 'lib/repositories/mccRepository.js'), 'utf8');
  const start = repository.indexOf('async createFarmer(ownerUserId, data)');
  const end = repository.indexOf('async updateFarmer(', start);
  const create = repository.slice(start, end);

  assert.ok(create.indexOf('SELECT id FROM public.users WHERE id = $1 FOR UPDATE')
    < create.indexOf('SELECT id FROM public.mcc_farmers'));
  assert.ok(create.indexOf('SELECT id FROM public.mcc_farmers')
    < create.indexOf('INSERT INTO public.mcc_farmers'));
  assert.match(create, /DUPLICATE_MCC_FARMER/);
  assert.match(create, /INSERT INTO public\.mcc_farmer_assignments[\s\S]*?ON CONFLICT \(owner_user_id, mcc_farmer_id\)[\s\S]*?DO NOTHING/);
});

test('Farmer period register uses only assignments eligible for its requested MCC collector and dates', async () => {
  const farmer = { id: 42, farmerCode: 'F-42', name: 'New Farmer' };
  let requested;
  const register = await mccService.getFarmerPeriodRegister({
    ownerUserId: 99,
    collectorId: 7,
    periodType: 'second-half',
    year: 2026,
    month: 4,
    repository: {
      getSettings: async () => ({ accountingMode: 'MODE_B', modeBActivatedAt: '2026-04-01', baseMilkPrice: 400 }),
      getCollectorById: async (ownerUserId, collectorId) => ownerUserId === 99 && collectorId === 7
        ? { id: 7, name: 'Assigned Collector' }
        : null,
      getFarmerPeriodRegister: async () => null,
      listEligibleFarmerAssignments: async (...args) => {
        requested = args;
        return [farmer];
      },
    },
  });

  assert.deepEqual(requested, [99, 7, '2026-04-16', '2026-04-30']);
  assert.equal(register.collector.name, 'Assigned Collector');
  assert.deepEqual(register.entries.map(({ mccFarmerId }) => mccFarmerId), [42]);
});

test('Collector account has no MCC register review route, page, or navigation dependency', () => {
  assert.equal(COLLECTOR_TABS.includes('periodic'), false);
  assert.equal(COLLECTOR_TABS.includes('collector-register-review'), false);
  assert.equal(DAIRY_TABS.includes('periodic'), true);

  const routeFiles = [
    'app/api/mcc/farmer-period-register/route.js',
    'app/api/mcc/farmer-period-register/finalize/route.js',
    'app/api/mcc/farmer-period-register/submit/route.js',
    'app/api/mcc/farmer-period-register/reopen/route.js',
    'app/api/mcc/farmer-period-register/review/route.js',
  ];
  for (const routeFile of routeFiles) {
    const source = fs.readFileSync(path.join(root, routeFile), 'utf8');
    assert.match(source, /requireAccountType\(user, 'COLLECTION_CENTER'\)/);
  }
  assert.equal(fs.existsSync(path.join(root, 'app/api/collector/farmer-period-register/route.js')), false);
  assert.equal(fs.existsSync(path.join(root, 'app/api/collector/farmer-period-register/confirm/route.js')), false);
  assert.equal(fs.existsSync(path.join(root, 'components/mcc/collector-register-review.tsx')), false);
  const workspace = fs.readFileSync(path.join(root, 'app/workspace.tsx'), 'utf8');
  assert.doesNotMatch(workspace, /collector-register-review|CollectorRegisterReview/);
  const repository = fs.readFileSync(path.join(root, 'lib/repositories/mccRepository.js'), 'utf8');
  assert.doesNotMatch(repository, /linked_collector_user_id/);
  const collectorsComponent = fs.readFileSync(path.join(root, 'components/mcc/mcc-collectors.tsx'), 'utf8');
  assert.doesNotMatch(collectorsComponent, /api\/collector-assignments|mccCollectorAccountUserId/);
});

test('MCC submit, review, and final confirmation remain versioned MCC-only transitions', async () => {
  const calls = [];
  const repository = {
    getSettings: async () => ({ accountingMode: 'MODE_B', farmerAccountingEnabled: true, modeBActivatedAt: '2026-01-01' }),
    submitFarmerPeriodRegister: async (...args) => calls.push(['submit', ...args]),
    confirmFarmerPeriodRegisterReview: async (...args) => calls.push(['review', ...args]),
  };
  await mccService.submitFarmerPeriodRegister({
    ownerUserId: 99, actorId: 99, registerId: 8, expectedVersion: 4, repository,
  });
  await mccService.confirmFarmerPeriodRegisterReview({
    ownerUserId: 99, actorId: 99, registerId: 8, expectedVersion: 5, repository,
  });

  assert.deepEqual(calls, [
    ['submit', 99, 99, 8, 4],
    ['review', 99, 99, 8, 5],
  ]);
  const repositorySource = fs.readFileSync(path.join(root, 'lib/repositories/mccRepository.js'), 'utf8');
  assert.match(repositorySource, /status = 'Submitted', submitted_at = NOW\(\)/);
  assert.match(repositorySource, /status = 'CollectorConfirmed', collector_confirmed_at = NOW\(\)/);
  assert.match(repositorySource, /status !== 'Submitted'/);
  assert.match(repositorySource, /status !== 'CollectorConfirmed'/);
  assert.match(repositorySource, /submitted_at = NULL[\s\S]*collector_confirmed_at = NULL/);
  assert.match(repositorySource, /WHERE r\.id = \$1 AND r\.owner_user_id = \$2/);
  assert.match(repositorySource, /'mcc_review_confirmed'/);
  assert.match(repositorySource, /MCC review must be completed before Manager finalization/);
});

test('Ibaruramari entries remain A–Z after combining persisted and newly eligible farmers', async () => {
  const register = await mccService.getFarmerPeriodRegister({
    ownerUserId: 99,
    collectorId: 7,
    periodType: 'first-half',
    year: 2026,
    month: 4,
    repository: {
      getSettings: async () => ({ accountingMode: 'MODE_B', farmerAccountingEnabled: true, modeBActivatedAt: '2026-01-01', baseMilkPrice: 400 }),
      getCollectorById: async () => ({ id: 7, name: 'Group' }),
      getFarmerPeriodRegister: async () => null,
      listEligibleFarmerAssignments: async () => [
        { id: 2, name: 'Zoe' },
        { id: 1, name: 'Aline' },
      ],
    },
  });
  assert.deepEqual(register.entries.map(({ farmerName }) => farmerName), ['Aline', 'Zoe']);
});

test('New Mode B registers start with zero period totals and do not import daily milk or financial rows', async () => {
  const farmer = {
    id: 42,
    farmerCode: 'F-42',
    name: 'Example Farmer',
    milkQuantity: 900,
    financialRecords: [{ category: 'Advance', amount: 700 }],
  };
  const register = await mccService.getFarmerPeriodRegister({
    ownerUserId: 99,
    collectorId: 7,
    periodType: 'first-half',
    year: 2026,
    month: 4,
    repository: {
      getSettings: async () => ({ accountingMode: 'MODE_B', modeBActivatedAt: '2026-04-01', baseMilkPrice: 400 }),
      getCollectorById: async () => ({ id: 7, name: 'Collector Seven' }),
      getFarmerPeriodRegister: async () => null,
      listEligibleFarmerAssignments: async () => [farmer],
    },
  });

  assert.equal(register.entries.length, 1);
  assert.equal(register.entries[0].milkQuantity, 0);
  assert.equal(register.entries[0].grossAmount, 0);
  assert.equal(register.entries[0].avance, 0);
  assert.equal(register.entries[0].ejoheza, 0);
});

test('Mode B saving uses the established base price and ignores unsupported adjustments and debt fields', async () => {
  let savedData;
  const farmer = { id: 42, farmerCode: 'F-42', name: 'Example Farmer' };
  const repository = {
    getSettings: async () => ({ accountingMode: 'MODE_B', modeBActivatedAt: '2026-04-01', baseMilkPrice: 400 }),
    getCollectorById: async () => ({ id: 7, name: 'Collector Seven' }),
    listEligibleFarmerAssignments: async () => [farmer],
    createOrUpdateFarmerPeriodRegister: async (_ownerId, _actorId, data) => { savedData = data; },
    getFarmerPeriodRegister: async () => ({
      id: 12,
      status: 'Draft',
      version: 2,
      entries: savedData.entries,
    }),
  };

  await mccService.saveFarmerPeriodRegister({
    ownerUserId: 99,
    actorId: 99,
    collectorId: 7,
    periodType: 'first-half',
    year: 2026,
    month: 4,
    expectedVersion: 1,
    entries: [{
      mccFarmerId: 42,
      milkQuantity: 10,
      milkPrice: 1,
      adjustments: 500,
      igipande: 100,
      avance: 50,
      ibindi: 25,
      ejoheza: 999,
      openingDebt: 800,
      debtRepayment: 200,
    }],
    repository,
  });

  assert.equal(savedData.entries[0].milkPrice, 400);
  assert.equal(savedData.entries[0].adjustments, 0);
  assert.equal(savedData.entries[0].openingDebt, 0);
  assert.equal(savedData.entries[0].debtRepayment, 0);
  assert.deepEqual(calculateFarmerPeriodAmounts(savedData.entries[0]), {
    grossAmount: 4000,
    adjustments: 0,
    openingDebt: 0,
    newDebt: 0,
    carryForwardUnpaid: 0,
    debtRepayment: 0,
    remainingDebt: 0,
    ejoheza: 500,
    netPayable: 3325,
  });
});

test('Mode B accounting stays blocked until the Manager explicitly activates the roster', async () => {
  await assert.rejects(
    mccService.getFarmerPeriodRegister({
      ownerUserId: 99,
      collectorId: 7,
      periodType: 'first-half',
      year: 2026,
      month: 4,
      repository: {
        getSettings: async () => ({ accountingMode: 'MODE_B', farmerAccountingEnabled: true, modeBActivatedAt: null }),
      },
    }),
    (error) => error.code === 'MODE_B_ACTIVATION_REQUIRED' && error.statusCode === 409
  );
});

test('Mode B report exports contain only the persisted farmer register, not Collector payroll', async () => {
  const report = {
    id: 12,
    status: 'Finalized',
    version: 4,
    year: 2026,
    month: 4,
    periodType: 'first-half',
    startDate: '2026-04-01',
    endDate: '2026-04-15',
    finalizedAt: '2026-04-16T08:00:00.000Z',
  };
  const collector = { name: 'Collector Seven', collectorCode: 'COL-007' };
  const entries = [{
    farmerCode: 'F-42',
    farmerName: 'Example Farmer',
    milkQuantity: 10,
    milkPrice: 400,
    grossAmount: 4000,
    igipande: 100,
    avance: 50,
    ibindi: 25,
    ejoheza: 500,
    netPayable: 3325,
  }];

  const pdf = await mccPdfService.renderFarmerPeriodRegister({
    org: { orgName: 'Test MCC' },
    register: report,
    collector,
    entries,
  });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const parsedPdf = await pdfjs.getDocument({ data: new Uint8Array(pdf) }).promise;
  const pdfText = (await parsedPdf.getPage(1).then((page) => page.getTextContent()))
    .items.map((item) => item.str).join(' ');
  assert.match(pdfText, /Example Farmer/);
  assert.match(pdfText, /3,325/);

  const excel = await mccExcelService.generateFarmerPeriodRegisterExcel({
    org: { orgName: 'Test MCC' },
    register: report,
    collector,
    entries,
  });
  const workbook = XLSX.read(excel, { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets['Farmer Period Register'], { header: 1 });
  assert.equal(rows[3][1], collector.name);
  assert.equal(rows[10][2], 'Example Farmer');
  assert.equal(rows[10][14], 3325);
  assert.equal(rows.some((row) => row.some((cell) => String(cell).includes('Collector personal payroll'))), false);
});

test('Mode B finalized reports consolidate immutable period snapshots without current-roster reassignment', async () => {
  function finalizedRegister(milkQuantity, igipande) {
    const grossAmount = milkQuantity * 400;
    const ejoheza = milkQuantity * 50;
    return {
      mccCollectorId: 7,
      collectorName: 'Collector Seven',
      snapshotData: {
        entries: [{
          mccFarmerId: 42,
          farmerCode: 'F-42',
          farmerName: 'Historical Farmer',
          milkQuantity,
          milkPrice: 400,
          grossAmount,
          ejoheza,
          igipande,
          avance: 0,
          ibindi: 0,
          netPayable: grossAmount - ejoheza - igipande,
        }],
      },
    };
  }
  const mockRepo = {
    getAccountingPeriod: async () => null,
    getSettings: async () => ({ accountingMode: 'MODE_B', farmerAccountingEnabled: true, baseMilkPrice: 400 }),
    listCollectors: async () => [{ id: 7, name: 'Collector Seven', collectorCode: 'COL-007' }],
    listDailyMilk: async () => [],
    listFinancials: async () => [],
    listFarmers: async () => ({
      data: [{ id: 42, name: 'Historical Farmer', farmerCode: 'F-42', mccCollectorId: 9, collectorName: 'New Collector' }],
    }),
    listFinalizedFarmerPeriodRegisters: async (_ownerUserId, { periodType }) => {
      if (periodType === 'first-half') return [finalizedRegister(8, 200)];
      if (periodType === 'second-half') return [finalizedRegister(2, 0)];
      return [];
    },
  };

  const firstHalf = await mccService.getPeriodSummary({
    ownerUserId: 99, periodType: 'first-half', year: 2026, month: 11,
    includeFarmers: true, repository: mockRepo,
  });
  assert.equal(firstHalf.farmers.length, 1);
  assert.equal(firstHalf.farmers[0].collectorId, 7);
  assert.equal(firstHalf.farmers[0].totalLiters, 8);
  assert.equal(firstHalf.farmers[0].grossAmount, 3200);
  assert.equal(firstHalf.farmers[0].ejohezaAmount, 400);
  assert.equal(firstHalf.farmers[0].otherDeductionsAmount, 200);
  assert.equal(firstHalf.farmers[0].netAmount, 2600);

  const monthly = await mccService.getMonthlyConsolidation({
    ownerUserId: 99, year: 2026, month: 11,
    includeFarmers: true, repository: mockRepo,
  });
  assert.equal(monthly.farmers.length, 1);
  assert.equal(monthly.farmers[0].collectorId, 7);
  assert.equal(monthly.farmers[0].totalLiters, 10);
  assert.equal(monthly.farmers[0].grossAmount, 4000);
  assert.equal(monthly.farmers[0].ejohezaAmount, 500);
  assert.equal(monthly.farmers[0].otherDeductionsAmount, 200);
  assert.equal(monthly.farmers[0].deductionsAmount, 700);
  assert.equal(monthly.farmers[0].netAmount, 3300);
  assert.equal(monthly.totalFarmerVolume, 10);
  assert.deepEqual(monthly.farmerRegisterPeriods, { firstHalfFinalized: true, secondHalfFinalized: true });
  assert.equal(monthly.farmerRegistersComplete, true);

  const partialMonthly = await mccService.getMonthlyConsolidation({
    ownerUserId: 99,
    year: 2026,
    month: 11,
    repository: {
      ...mockRepo,
      listFinalizedFarmerPeriodRegisters: async (_ownerId, { periodType }) => (
        periodType === 'first-half' ? [finalizedRegister(8, 200)] : []
      ),
    },
  });
  assert.equal(partialMonthly.farmerRegistersComplete, false);
  assert.deepEqual(partialMonthly.farmerRegisterPeriods, { firstHalfFinalized: true, secondHalfFinalized: false });
  assert.equal(partialMonthly.totalFarmerVolume, 8);

  const partialPdf = await mccPdfService.renderMonthlyAccountingReport({
    org: { orgName: 'Test MCC' },
    year: 2026,
    month: 11,
    monthly: partialMonthly,
  });
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const parsedMonthlyPdf = await pdfjs.getDocument({ data: new Uint8Array(partialPdf) }).promise;
  const monthlyPdfText = (await parsedMonthlyPdf.getPage(1).then((page) => page.getTextContent()))
    .items.map((item) => item.str).join(' ');
  assert.match(monthlyPdfText, /PERIOD 1: FINALIZED/);
  assert.match(monthlyPdfText, /PERIOD 2: NOT FINALIZED/);

  const monthlyExcel = await mccExcelService.generateMonthlySummaryExcel({
    org: { orgName: 'Test MCC' },
    year: 2026,
    month: 11,
    monthly: partialMonthly,
  });
  const monthlyWorkbook = XLSX.read(monthlyExcel, { type: 'buffer' });
  const monthlyRows = XLSX.utils.sheet_to_json(monthlyWorkbook.Sheets['Monthly Consolidation'], { header: 1 });
  assert.ok(monthlyRows.some((row) => row[0] === 'Farmer register Period 2 (16–end):' && row[1] === 'Not finalized'));
});
