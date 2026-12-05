const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');
const mccService = require('../lib/services/mcc-service');
const mccPdfService = require('../lib/services/mcc-pdf-service');
const mccExcelService = require('../lib/services/mcc-excel-service');
const {
  calculateFarmerPeriodAmounts,
  hasMaterialFarmerPeriodChanges,
} = require('../lib/utils/mcc-farmer-period-accounting');
const { resolveEffectiveFarmerAssignments } = require('../lib/utils/mcc-farmer-period-assignment');
const { createRequestEpoch } = require('../lib/utils/request-epoch');
const { loadFarmerPeriodRegister } = require('../lib/utils/mcc-farmer-period-register-loader');
const { getAccountingDate } = require('../lib/utils/accounting-period');
const { COLLECTOR_TABS, DAIRY_TABS } = require('../lib/workspace-navigation');
const postgres = require('../lib/postgres');

const root = process.cwd();
const configuredPriceSettings = (overrides = {}) => ({
  accountingMode: 'MODE_B',
  modeBActivatedAt: '2026-01-01',
  baseMilkPrice: 400,
  updatedAt: '2026-03-01T00:00:00.000Z',
  ...overrides,
});
async function extractPdfText(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const document = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const pages = await Promise.all(Array.from({ length: document.numPages }, async (_, index) => {
    const page = await document.getPage(index + 1);
    const content = await page.getTextContent();
    return content.items.map((item) => item.str).join(' ');
  }));
  return pages.join(' ');
}

test('Mode B repository queries match the register columns defined by migration 035', () => {
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations/035_mcc_mode_b_period_register.sql'), 'utf8');
  const repository = fs.readFileSync(path.join(root, 'lib/repositories/mccRepository.js'), 'utf8');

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
  assert.doesNotMatch(repository, /r\.submitted_by|r\.submitted_at|r\.collector_confirmed_by|r\.collector_confirmed_at/);
  assert.doesNotMatch(repository, /submitted_by\s*=|submitted_at\s*=|collector_confirmed_by\s*=|collector_confirmed_at\s*=/);
  assert.match(repository, /FROM public\.mcc_farmer_period_registers r/);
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

test('Mode B assignment query scopes to the MCC and evaluates ownership on period end', () => {
  const repository = fs.readFileSync(path.join(root, 'lib/repositories/mccRepository.js'), 'utf8');
  const start = repository.indexOf('async listEligibleFarmerAssignments(');
  const end = repository.indexOf('async getFarmerPeriodRegister(', start);
  const query = repository.slice(start, end);

  assert.match(query, /a\.owner_user_id = \$1/);
  assert.match(query, /a\.effective_start <= \$2::date/);
  assert.match(query, /a\.effective_end IS NULL OR a\.effective_end >= \$2::date/);
  assert.match(query, /f\.owner_user_id = \$1/);
  assert.match(query, /f\.owner_user_id = a\.owner_user_id AND f\.id = a\.mcc_farmer_id/);
  assert.match(query, /SELECT DISTINCT f\.id/);
  assert.doesNotMatch(query, /\bLIMIT\b/i);
  assert.match(repository, /resolveEffectiveFarmerAssignments\(res\.rows, ownerUserId, collectorId\)/);
});

test('Farmer period ownership follows the final day for unchanged and transferred assignments', () => {
  const a = { ownerUserId: 99, mccCollectorId: 7, id: 42, name: 'Farmer', effectiveStart: '2026-01-01', effectiveEnd: null };
  const b = { ownerUserId: 99, mccCollectorId: 8, id: 42, name: 'Farmer', effectiveStart: '2026-04-08', effectiveEnd: null };
  const assignmentRowsOn = (rows, endDate) => rows.filter((row) => (
    row.ownerUserId === 99
    && row.effectiveStart <= endDate
    && (!row.effectiveEnd || row.effectiveEnd >= endDate)
  ));
  const assignedTo = (rows, collectorId, endDate) => resolveEffectiveFarmerAssignments(
    assignmentRowsOn(rows, endDate), 99, collectorId
  );

  assert.deepEqual(assignedTo([a], 7, '2026-04-15').map((row) => row.id), [42]);
  assert.deepEqual(assignedTo([
    { ...a, effectiveEnd: '2026-04-07' },
    b,
  ], 7, '2026-04-15'), []);
  assert.deepEqual(assignedTo([
    { ...a, effectiveEnd: '2026-04-07' },
    b,
  ], 8, '2026-04-15').map((row) => row.id), [42]);
  assert.deepEqual(assignedTo([
    { ...b, effectiveEnd: '2026-04-07' },
    { ...a, effectiveStart: '2026-04-08' },
  ], 7, '2026-04-15').map((row) => row.id), [42]);
  assert.deepEqual(assignedTo([{ ...a, effectiveEnd: '2026-04-14' }], 7, '2026-04-15'), []);
  assert.deepEqual(assignedTo([{ ...b, effectiveStart: '2026-04-15' }], 8, '2026-04-15').map((row) => row.id), [42]);
  assert.deepEqual(assignedTo([], 7, '2026-04-15'), []);
});

test('Duplicate same-Collector assignments deduplicate; conflicting or cross-MCC assignments fail closed', () => {
  const row = { ownerUserId: 99, mccCollectorId: 7, id: 42, name: 'Farmer' };
  assert.deepEqual(resolveEffectiveFarmerAssignments([row, { ...row }], 99, 7), [row]);
  assert.throws(
    () => resolveEffectiveFarmerAssignments([row, { ...row, mccCollectorId: 8 }], 99, 7),
    (error) => error.code === 'MCC_FARMER_ASSIGNMENT_CONFLICT' && error.statusCode === 409
  );
  assert.throws(
    () => resolveEffectiveFarmerAssignments([{ ...row, ownerUserId: 100 }], 99, 7),
    (error) => error.code === 'MCC_FARMER_OWNER_MISMATCH' && error.statusCode === 403
  );
});

test('Out-of-order farmer-register responses cannot overwrite the newest selection', async () => {
  const epoch = createRequestEpoch();
  const deferred = () => {
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    return { promise, resolve };
  };
  const oldResponse = deferred();
  const newResponse = deferred();
  let visibleRegister = null;
  const oldId = epoch.next();
  const oldRequest = loadFarmerPeriodRegister({
    fetchImpl: () => oldResponse.promise,
    url: '/register?collectorId=7',
    isCurrent: () => epoch.isCurrent(oldId),
  }).then((result) => {
    if (result) visibleRegister = result;
  });
  const newId = epoch.next();
  const newRequest = loadFarmerPeriodRegister({
    fetchImpl: () => newResponse.promise,
    url: '/register?collectorId=8',
    isCurrent: () => epoch.isCurrent(newId),
  }).then((result) => {
    if (result) visibleRegister = result;
  });

  newResponse.resolve({ ok: true, json: async () => ({ collectorId: 8, entries: [{ mccFarmerId: 80 }] }) });
  await newRequest;
  oldResponse.resolve({ ok: true, json: async () => ({ collectorId: 7, entries: [{ mccFarmerId: 70 }] }) });
  await oldRequest;

  assert.equal(visibleRegister.collectorId, 8);
  assert.deepEqual(visibleRegister.entries.map((entry) => entry.mccFarmerId), [80]);
});

test('Rapid Collector switching invalidates each previous request', async () => {
  const epoch = createRequestEpoch();
  const requests = [];
  let visibleRegister = null;
  const start = (collectorId) => {
    const requestId = epoch.next();
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    requests.push({ collectorId, resolve });
    const loaded = loadFarmerPeriodRegister({
      fetchImpl: () => promise,
      url: `/register?collectorId=${collectorId}`,
      isCurrent: () => epoch.isCurrent(requestId),
    }).then((result) => {
      if (result) visibleRegister = result;
    });
    return { loaded, resolve };
  };

  const first = start(7);
  const second = start(8);
  const current = start(9);
  current.resolve({ ok: true, json: async () => ({ collectorId: 9, entries: [] }) });
  await current.loaded;
  first.resolve({ ok: true, json: async () => ({ collectorId: 7, entries: [{ mccFarmerId: 70 }] }) });
  second.resolve({ ok: true, json: async () => ({ collectorId: 8, entries: [{ mccFarmerId: 80 }] }) });
  await Promise.all([first.loaded, second.loaded]);

  assert.equal(visibleRegister.collectorId, 9);
  assert.deepEqual(visibleRegister.entries, []);
  const component = fs.readFileSync(path.join(root, 'components/mcc/mcc-periodic-register.tsx'), 'utf8');
  assert.match(component, /new AbortController\(\)/);
  assert.match(component, /registerKey === selectionKey \? register : null/);
  assert.match(component, /requestEpoch\.current\.isCurrent\(requestId\)/);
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
      getSettings: async () => configuredPriceSettings({ modeBActivatedAt: '2026-04-01' }),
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

  assert.deepEqual(requested, [99, 7, '2026-04-30']);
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
    'app/api/mcc/farmer-period-register/signature/route.js',
  ];
  for (const routeFile of routeFiles) {
    const source = fs.readFileSync(path.join(root, routeFile), 'utf8');
    assert.match(source, /requireAccountType\(user, 'COLLECTION_CENTER'\)/);
  }
  assert.equal(fs.existsSync(path.join(root, 'app/api/mcc/farmer-period-register/submit/route.js')), false);
  assert.equal(fs.existsSync(path.join(root, 'app/api/mcc/farmer-period-register/reopen/route.js')), false);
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

test('MCC Manager records the Collector physical signature without a Collector login transition', async () => {
  const calls = [];
  const repository = {
    getSettings: async () => ({ accountingMode: 'MODE_B', farmerAccountingEnabled: true, modeBActivatedAt: '2026-01-01' }),
    recordCollectorPhysicalSignature: async (...args) => calls.push(['signature', ...args]),
  };
  await mccService.recordCollectorPhysicalSignature({
    ownerUserId: 99, actorId: 99, registerId: 8, expectedVersion: 4, repository,
  });

  assert.deepEqual(calls, [['signature', 99, 99, 8, 4]]);
  const repositorySource = fs.readFileSync(path.join(root, 'lib/repositories/mccRepository.js'), 'utf8');
  assert.match(repositorySource, /'collector_physical_signature_recorded'/);
  assert.match(repositorySource, /new_data->>'registerVersion' = \$3::text/);
  assert.match(repositorySource, /Only a saved draft can be finalized/);
  assert.doesNotMatch(repositorySource, /linked_collector_user_id|CollectorConfirmed|submitted_by/);
});

test('Ibaruramari entries remain A–Z after combining persisted and newly eligible farmers', async () => {
  const register = await mccService.getFarmerPeriodRegister({
    ownerUserId: 99,
    collectorId: 7,
    periodType: 'first-half',
    year: 2026,
    month: 4,
    repository: {
      getSettings: async () => configuredPriceSettings({ farmerAccountingEnabled: true }),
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

test('Mode B register returns all selected-collector farmers and an empty array for a genuinely empty roster', async () => {
  const assignments = [
    { ownerUserId: 99, mccCollectorId: 7, id: 2, name: 'Zoe' },
    { ownerUserId: 99, mccCollectorId: 7, id: 1, name: 'Aline' },
    { ownerUserId: 99, mccCollectorId: 8, id: 3, name: 'Other Collector Farmer' },
    { ownerUserId: 100, mccCollectorId: 7, id: 4, name: 'Other MCC Farmer' },
  ];
  const repository = {
    getSettings: async () => configuredPriceSettings(),
    getCollectorById: async (ownerUserId, collectorId) => (
      ownerUserId === 99 && [7, 8].includes(Number(collectorId)) ? { id: Number(collectorId), name: 'Collector' } : null
    ),
    getFarmerPeriodRegister: async () => null,
    listEligibleFarmerAssignments: async (ownerUserId, collectorId) => assignments.filter((farmer) => (
      farmer.ownerUserId === ownerUserId && farmer.mccCollectorId === collectorId
    )),
  };
  const register = await mccService.getFarmerPeriodRegister({
    ownerUserId: 99, collectorId: 7, periodType: 'first-half', year: 2026, month: 4, repository,
  });
  assert.deepEqual(register.entries.map(({ farmerName }) => farmerName), ['Aline', 'Zoe']);

  const emptyRegister = await mccService.getFarmerPeriodRegister({
    ownerUserId: 99,
    collectorId: 8,
    periodType: 'first-half',
    year: 2026,
    month: 4,
    repository: { ...repository, listEligibleFarmerAssignments: async () => [] },
  });
  assert.deepEqual(emptyRegister.entries, []);
  const component = fs.readFileSync(path.join(root, 'components/mcc/mcc-periodic-register.tsx'), 'utf8');
  assert.match(component, /No farmers were assigned to this Collector for this period/);
  assert.match(component, /setError\(reason\.message \|\| 'Failed to load register\.'/);
});

test('Finalized farmer register reads do not depend on the current roster or rewrite historical entries', async () => {
  const historicalEntries = [{ mccFarmerId: 42, farmerName: 'Historical Farmer', milkQuantity: 12, ejoheza: 600 }];
  let assignmentReads = 0;
  const register = await mccService.getFarmerPeriodRegister({
    ownerUserId: 99,
    collectorId: 7,
    periodType: 'first-half',
    year: 2025,
    month: 8,
    repository: {
      getSettings: async () => ({ accountingMode: 'MODE_B', modeBActivatedAt: '2025-01-01' }),
      getCollectorById: async () => ({ id: 7, name: 'Collector', customPricePerLiter: 400, transportRatePerLiter: 0, customAdditionalRate: 0 }),
      getFarmerPeriodRegister: async () => ({
        id: 12, status: 'Draft', version: 1,
        milkPriceSnapshot: 400, transportRatePerLiterSnapshot: 0,
        entries: savedEntries || [],
      }),
      getFarmerPeriodRegister: async () => ({ id: 10, status: 'Finalized', entries: historicalEntries }),
      listEligibleFarmerAssignments: async () => {
        assignmentReads += 1;
        throw new Error('Current assignments are unavailable.');
      },
    },
  });
  assert.deepEqual(register.entries, historicalEntries);
  assert.equal(assignmentReads, 0);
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
      getSettings: async () => configuredPriceSettings({ modeBActivatedAt: '2026-04-01' }),
      getCollectorById: async () => ({ id: 7, name: 'Collector Seven', customPricePerLiter: 400, customAdditionalRate: 0 }),
      getFarmerPeriodRegister: async () => null,
      listEligibleFarmerAssignments: async () => [farmer],
    },
  });

  assert.equal(register.entries.length, 1);
  assert.equal(register.entries[0].milkQuantity, null);
  assert.equal(register.entries[0].grossAmount, 0);
  assert.equal(register.entries[0].avance, 0);
  assert.equal(register.entries[0].ejoheza, 0);
});

test('Mode B saving uses the established base price and ignores unsupported adjustments and debt fields', async () => {
  let savedData;
  const farmer = { id: 42, farmerCode: 'F-42', name: 'Example Farmer' };
  const repository = {
    getSettings: async () => configuredPriceSettings({ modeBActivatedAt: '2026-04-01' }),
    getCollectorById: async () => ({ id: 7, name: 'Collector Seven', customPricePerLiter: 400, transportRatePerLiter: 2, customAdditionalRate: 0 }),
    getFarmerPeriodRegister: async () => ({
      id: 12,
      status: 'Draft',
      version: 1,
      milkPriceSnapshot: 400,
      transportRatePerLiterSnapshot: 2,
      entries: [],
    }),
    listEligibleFarmerAssignments: async () => [farmer],
    createOrUpdateFarmerPeriodRegister: async (_ownerId, _actorId, data) => { savedData = data; },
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
      transportRatePerLiter: 999,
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
  assert.equal(savedData.entries[0].transportRatePerLiter, 2);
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
    transportRatePerLiter: 2,
    transportAmount: 20,
    ejoheza: 500,
    netPayable: 3305,
  });
});

test('Mode B Ukwezi parity calculates Ejoheza independently, keeps cents, and deducts approved register fields once', () => {
  const amounts = calculateFarmerPeriodAmounts({
    milkQuantity: 100,
    milkPrice: 400,
    transportRatePerLiter: 2,
    igipande: 100,
    avance: 50,
    ibindi: 25,
    ejoheza: 9999,
  });
  assert.equal(amounts.grossAmount, 40000);
  assert.equal(amounts.ejoheza, 5000);
  assert.equal(amounts.transportAmount, 200);
  assert.equal(amounts.netPayable, 34625);
  assert.equal(calculateFarmerPeriodAmounts({ milkQuantity: 0, milkPrice: null }).ejoheza, 0);
  assert.equal(calculateFarmerPeriodAmounts({ milkQuantity: 0.01, milkPrice: 400 }).ejoheza, 0.5);
  assert.throws(
    () => calculateFarmerPeriodAmounts({ milkQuantity: 100, milkPrice: null }),
    (error) => error.code === 'MCC_FARMER_PRICE_UNAVAILABLE' && error.statusCode === 409
  );
});

test('Collector price and transport configuration are saved independently to each period snapshot', async () => {
  const saved = new Map();
  const repository = {
    getSettings: async () => configuredPriceSettings(),
    getCollectorById: async (_ownerId, collectorId) => ({
      id: collectorId,
      name: `Collector ${collectorId}`,
      customPricePerLiter: null,
      transportRatePerLiter: null,
    }),
    saveFarmerPeriodConfiguration: async (_ownerId, _actorId, data) => {
      saved.set(data.collectorId, data);
    },
    getFarmerPeriodRegister: async (_ownerId, { collectorId }) => ({
      id: collectorId,
      status: 'Draft',
      version: 1,
      milkPriceSnapshot: saved.get(collectorId).milkPriceSnapshot,
      transportRatePerLiterSnapshot: saved.get(collectorId).transportRatePerLiterSnapshot,
      entries: [],
    }),
    listEligibleFarmerAssignments: async () => [],
  };

  const collectorSeven = await mccService.saveFarmerPeriodConfiguration({
    ownerUserId: 99, actorId: 99, collectorId: 7,
    periodType: 'first-half', year: 2026, month: 4,
    milkPrice: 410, transportRatePerLiter: 3.25, expectedVersion: null, repository,
  });
  const collectorEight = await mccService.saveFarmerPeriodConfiguration({
    ownerUserId: 99, actorId: 99, collectorId: 8,
    periodType: 'first-half', year: 2026, month: 4,
    milkPrice: 425, transportRatePerLiter: 1.5, expectedVersion: null, repository,
  });

  assert.deepEqual(collectorSeven.configuration, {
    milkPrice: 410, transportRatePerLiter: 3.25, savedForPeriod: true,
  });
  assert.deepEqual(collectorEight.configuration, {
    milkPrice: 425, transportRatePerLiter: 1.5, savedForPeriod: true,
  });
  assert.deepEqual(calculateFarmerPeriodAmounts({
    milkQuantity: 10.5, milkPrice: collectorSeven.configuration.milkPrice,
    transportRatePerLiter: collectorSeven.configuration.transportRatePerLiter,
  }), {
    grossAmount: 4305, adjustments: 0, openingDebt: 0, newDebt: 0,
    carryForwardUnpaid: 0, debtRepayment: 0, remainingDebt: 0,
    transportRatePerLiter: 3.25, transportAmount: 34.13,
    ejoheza: 525, netPayable: 3745.87,
  });
  assert.deepEqual(calculateFarmerPeriodAmounts({
    milkQuantity: 10, milkPrice: collectorEight.configuration.milkPrice,
    transportRatePerLiter: collectorEight.configuration.transportRatePerLiter,
  }), {
    grossAmount: 4250, adjustments: 0, openingDebt: 0, newDebt: 0,
    carryForwardUnpaid: 0, debtRepayment: 0, remainingDebt: 0,
    transportRatePerLiter: 1.5, transportAmount: 15,
    ejoheza: 500, netPayable: 3735,
  });
  assert.equal(saved.get(7).collectorId, 7);
  assert.equal(saved.get(8).collectorId, 8);
});

test('Missing Collector-specific period configuration never falls back to a global price', async () => {
  const baseArgs = {
    ownerUserId: 99,
    collectorId: 7,
    periodType: 'first-half',
    year: 2026,
    month: 4,
  };
  const historical = await mccService.getFarmerPeriodRegister({
    ...baseArgs,
    repository: {
      getSettings: async () => configuredPriceSettings({
        baseMilkPrice: 500,
        updatedAt: '2026-04-20T00:00:00.000Z',
      }),
      getAccountingPeriod: async () => ({
        status: 'Approved',
        snapshotData: { settings: { baseMilkPrice: 350 } },
      }),
      getCollectorById: async () => ({ id: 7, name: 'Collector' }),
      getFarmerPeriodRegister: async () => null,
      listEligibleFarmerAssignments: async () => [{ id: 42, name: 'Farmer' }],
    },
  });
  assert.equal(historical.configuration.milkPrice, null);
  assert.equal(historical.configuration.transportRatePerLiter, null);
  assert.equal(historical.entries[0].grossAmount, 0);

  const missingConfiguration = await mccService.getFarmerPeriodRegister({
      ...baseArgs,
      repository: {
        getSettings: async () => configuredPriceSettings({
          baseMilkPrice: 500,
          updatedAt: '2026-04-10T00:00:00.000Z',
        }),
        getAccountingPeriod: async () => null,
        getCollectorById: async () => ({ id: 7, name: 'Collector', customPricePerLiter: null, customAdditionalRate: 0 }),
        getFarmerPeriodRegister: async () => null,
        listEligibleFarmerAssignments: async () => [{ id: 42, name: 'Farmer' }],
      },
    });
  assert.equal(missingConfiguration.configuration.milkPrice, null);
  assert.equal(missingConfiguration.configuration.transportRatePerLiter, null);
  assert.equal(missingConfiguration.entries[0].milkQuantity, null);
});

test('Farmer search UI preserves the full register and distinguishes blank from explicit zero', () => {
  const component = fs.readFileSync(path.join(root, 'components/mcc/mcc-periodic-register.tsx'), 'utf8');
  assert.match(component, /Search farmers/);
  assert.match(component, /toLocaleLowerCase\(\)\.includes\(normalizedSearch\)/);
  assert.match(component, /No farmers match your search/);
  assert.match(component, /milkQuantity: value === '' \? null/);
  assert.match(component, /Confirm configuration for this period/);
  assert.match(component, /Save period configuration/);
  assert.match(component, /Missing: transport charge rate/);

  assert.equal(calculateFarmerPeriodAmounts({
    milkQuantity: null,
    milkPrice: 400,
    igipande: 0,
    avance: 0,
    ibindi: 0,
  }).grossAmount, 0);
  assert.equal(calculateFarmerPeriodAmounts({
    milkQuantity: 0,
    milkPrice: 400,
    igipande: 0,
    avance: 0,
    ibindi: 0,
  }).ejoheza, 0);
});

test('Financial changes to only Ejoheza or net payable are material register changes', () => {
  const entry = {
    ownerUserId: 99,
    mccCollectorId: 7,
    mccFarmerId: 42,
    milkQuantity: 100,
    milkPrice: 400,
    transportRatePerLiter: 2,
    transportAmount: 200,
    grossAmount: 40000,
    ejoheza: 5000,
    netPayable: 35000,
  };
  assert.equal(hasMaterialFarmerPeriodChanges(entry, { ...entry, ejoheza: 0 }), true);
  assert.equal(hasMaterialFarmerPeriodChanges(entry, { ...entry, netPayable: 34999 }), true);
  assert.equal(hasMaterialFarmerPeriodChanges(entry, { ...entry, transportRatePerLiter: 3 }), true);
  assert.equal(hasMaterialFarmerPeriodChanges(entry, { ...entry, transportAmount: 201 }), true);
  assert.equal(hasMaterialFarmerPeriodChanges(entry, { ...entry }), false);
});

test('Concurrent Mode B saves reject stale versions and roll back', async () => {
  const originalGetPool = postgres.getPool;
  const repositoryPath = require.resolve('../lib/repositories/mccRepository');
  const statements = [];
  const fakePool = {
    connect: async () => ({
      query: async (statement) => {
        const sql = statement.replace(/\s+/g, ' ').trim();
        statements.push(sql);
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [] };
        if (sql.startsWith('INSERT INTO public.mcc_accounting_periods')) return { rows: [{ id: 3 }] };
        if (sql.startsWith('INSERT INTO public.mcc_farmer_period_registers')) {
          return { rows: [{ id: 8, status: 'Draft', version: 2 }] };
        }
        if (sql.startsWith('SELECT version FROM public.mcc_farmer_period_registers')) {
          return { rows: [{ version: 3 }] };
        }
        throw new Error(`Unexpected SQL in concurrent save test: ${sql}`);
      },
      release: () => {},
    }),
  };
  postgres.getPool = () => fakePool;
  delete require.cache[repositoryPath];
  const repository = require(repositoryPath);
  try {
    await assert.rejects(
      repository.createOrUpdateFarmerPeriodRegister(99, 99, {
        collectorId: 7,
        periodType: 'first-half',
        year: 2026,
        month: 4,
        startDate: '2026-04-01',
        endDate: '2026-04-15',
        expectedVersion: 2,
        entries: [],
      }),
      (error) => error.code === 'STALE_REGISTER_VERSION' && error.statusCode === 409
    );
    assert.ok(statements.some((sql) => /SELECT version .* FOR UPDATE/.test(sql)));
    assert.ok(statements.includes('ROLLBACK'));
    assert.equal(statements.includes('COMMIT'), false);
  } finally {
    postgres.getPool = originalGetPool;
    delete require.cache[repositoryPath];
  }
});

test('Mode B finalization without a signature for the saved version fails transactionally', async () => {
  const originalGetPool = postgres.getPool;
  const repositoryPath = require.resolve('../lib/repositories/mccRepository');
  const statements = [];
  const fakePool = {
    connect: async () => ({
      query: async (statement) => {
        const sql = statement.replace(/\s+/g, ' ').trim();
        statements.push(sql);
        if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [] };
        if (sql.startsWith('SELECT * FROM public.mcc_farmer_period_registers')) {
          return { rows: [{
            id: 8,
            owner_user_id: 99,
            version: 4,
            status: 'Draft',
            end_date: '2026-04-15',
          }] };
        }
        if (sql.startsWith('SELECT EXISTS')) return { rows: [{ signature_recorded: false }] };
        throw new Error(`Unexpected SQL in failed finalization test: ${sql}`);
      },
      release: () => {},
    }),
  };
  postgres.getPool = () => fakePool;
  delete require.cache[repositoryPath];
  const repository = require(repositoryPath);
  try {
    await assert.rejects(
      repository.finalizeFarmerPeriodRegister(99, 99, 8, 4),
      (error) => error.code === 'COLLECTOR_SIGNATURE_REQUIRED' && error.statusCode === 409
    );
    assert.ok(statements.includes('ROLLBACK'));
    assert.equal(statements.includes('COMMIT'), false);
    assert.equal(statements.some((sql) => sql.startsWith('UPDATE public.mcc_farmer_period_registers')), false);
  } finally {
    postgres.getPool = originalGetPool;
    delete require.cache[repositoryPath];
  }
});

test('Established Ukwezi calculation excludes manual Ejoheza rows and farmer deductions from Collector payroll', async () => {
  const report = await mccService.calculatePeriodData({
    ownerUserId: 99,
    periodType: 'first-half',
    year: 2026,
    month: 4,
    includeFarmers: true,
    repository: {
      getSettings: async () => ({ accountingMode: 'MODE_A', baseMilkPrice: 400, additionalRate: 0 }),
      listCollectors: async () => [{ id: 7, name: 'Collector', customPricePerLiter: null, customAdditionalRate: null }],
      listDailyMilk: async () => [{
        mccCollectorId: 7,
        mccFarmerId: 42,
        recordDate: '2026-04-04',
        status: 'valid',
        morningLiters: 5,
        eveningLiters: 5,
        totalLiters: 10,
      }],
      listFinancials: async () => [
        { mccCollectorId: 7, mccFarmerId: 42, category: 'Ejoheza', amount: 500 },
        { mccCollectorId: 7, mccFarmerId: 42, category: 'Advance', amount: 30 },
        { mccCollectorId: 7, mccFarmerId: null, category: 'Transport', amount: 50 },
      ],
      listFarmers: async () => ({
        data: [{ id: 42, name: 'Farmer', mccCollectorId: 7 }],
      }),
    },
  });
  assert.equal(report.collectors[0].ejohezaAmount, 500);
  assert.equal(report.collectors[0].otherDeductionsAmount, 50);
  assert.equal(report.collectors[0].deductionsAmount, 550);
  assert.equal(report.farmers[0].ejohezaAmount, 500);
  assert.equal(report.farmers[0].otherDeductionsAmount, 30);
  assert.equal(report.farmers[0].deductionsAmount, 530);
});

test('Manager can save completed-period litres for every assigned farmer', async () => {
  const roster = [
    { id: 42, farmerCode: 'F-42', name: 'Aline' },
    { id: 43, farmerCode: 'F-43', name: 'Zoe' },
  ];
  let savedEntries;
  const repository = {
    getSettings: async () => configuredPriceSettings({ modeBActivatedAt: '2026-04-01' }),
    getCollectorById: async () => ({ id: 7, name: 'Collector', customPricePerLiter: 400, transportRatePerLiter: 0, customAdditionalRate: 0 }),
    getFarmerPeriodRegister: async () => ({
      id: 12, status: 'Draft', version: 1,
      milkPriceSnapshot: 400, transportRatePerLiterSnapshot: 0,
      entries: savedEntries || [],
    }),
    listEligibleFarmerAssignments: async () => roster,
    createOrUpdateFarmerPeriodRegister: async (_ownerId, _actorId, data) => { savedEntries = data.entries; },
  };
  const result = await mccService.saveFarmerPeriodRegister({
    ownerUserId: 99,
    actorId: 99,
    collectorId: 7,
    periodType: 'second-half',
    year: 2026,
    month: 4,
    expectedVersion: 1,
    entries: [
      { mccFarmerId: 42, milkQuantity: 10 },
      { mccFarmerId: 43, milkQuantity: 4.5 },
    ],
    repository,
  });
  assert.deepEqual(result.entries.map(({ mccFarmerId, milkQuantity }) => [mccFarmerId, milkQuantity]), [[42, 10], [43, 4.5]]);
  assert.deepEqual(savedEntries.map((entry) => calculateFarmerPeriodAmounts(entry).ejoheza), [500, 225]);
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
  const collector = { name: 'Collector Seven', collectorCode: 'COL-007', customAdditionalRate: 10 };
  const farmerAccountNumber = '00001234567890123456';
  const entries = [{
    mccFarmerId: 42,
    farmerCode: 'F-42',
    farmerName: 'Example Farmer',
    bankName: 'Test Bank',
    accountNumber: farmerAccountNumber,
    milkQuantity: 10,
    milkPrice: 400,
    transportRatePerLiter: 2,
    transportAmount: 20,
    grossAmount: 4000,
    igipande: 100,
    avance: 50,
    ibindi: 25,
    ejoheza: 500,
    netPayable: 3305,
  }];
  entries.push(
    { ...entries[0] },
    {
      mccFarmerId: 43,
      farmerCode: 'F-43',
      farmerName: 'Blank Farmer',
      milkQuantity: null,
    },
    {
      mccFarmerId: 44,
      farmerCode: 'F-44',
      farmerName: 'Zero Farmer',
      milkQuantity: 0,
      milkPrice: 400,
      transportRatePerLiter: 2,
      transportAmount: 0,
      grossAmount: 0,
      igipande: 0,
      avance: 0,
      ibindi: 0,
      ejoheza: 0,
      netPayable: 0,
    }
  );
  const displayedAmounts = calculateFarmerPeriodAmounts(entries[0]);
  assert.equal(displayedAmounts.ejoheza, entries[0].ejoheza);
  assert.equal(displayedAmounts.netPayable, entries[0].netPayable);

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
  assert.match(pdfText, /Zero Farmer/);
  assert.doesNotMatch(pdfText, /Blank Farmer/);
  assert.equal((pdfText.match(/Example Farmer/g) || []).length, 1);
  assert.ok(pdfText.includes(farmerAccountNumber));
  assert.ok(pdfText.includes('Account: —'));
  assert.doesNotMatch(pdfText, /Collector bonus/i);
  assert.match(pdfText, /500/);
  assert.match(pdfText, /3,305/);

  const excel = await mccExcelService.generateFarmerPeriodRegisterExcel({
    org: { orgName: 'Test MCC' },
    register: report,
    collector,
    entries,
  });
  const workbook = XLSX.read(excel, { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets['Farmer Period Register'], { header: 1 });
  assert.equal(rows[3][1], collector.name);
  const exampleRow = rows.find((row) => row[2] === 'Example Farmer');
  const zeroRow = rows.find((row) => row[2] === 'Zero Farmer');
  const totalRow = rows.find((row) => row[0] === 'TOTAL');
  assert.ok(exampleRow);
  assert.ok(zeroRow);
  assert.equal(exampleRow[6], farmerAccountNumber);
  assert.equal(typeof exampleRow[6], 'string');
  assert.equal(zeroRow[6], '—');
  assert.doesNotMatch(rows.flat().join(' '), /Collector bonus/i);
  assert.equal(rows.some((row) => row[2] === 'Blank Farmer'), false);
  assert.equal(rows.filter((row) => row[2] === 'Example Farmer').length, 1);
  assert.equal(exampleRow[10], 20);
  assert.equal(exampleRow[14], displayedAmounts.ejoheza);
  assert.equal(exampleRow[15], 3305);
  assert.equal(zeroRow[7], 0);
  assert.equal(totalRow[10], 20);
  assert.equal(totalRow[14], displayedAmounts.ejoheza);
  assert.equal(totalRow[15], displayedAmounts.netPayable);
  assert.equal(rows.some((row) => row.some((cell) => String(cell).includes('Collector personal payroll'))), false);

  const fractionalEntry = {
    mccFarmerId: 43,
    farmerName: 'Fractional Farmer',
    milkQuantity: 0.01,
    milkPrice: 400,
    transportRatePerLiter: 1.25,
    transportAmount: 0.01,
    grossAmount: 4,
    igipande: 3,
    avance: 0,
    ibindi: 0,
    ejoheza: 0.5,
    netPayable: 0.49,
  };
  const fractionalAmounts = calculateFarmerPeriodAmounts(fractionalEntry);
  const fractionalPdf = await mccPdfService.renderFarmerPeriodRegister({
    org: { orgName: 'Test MCC' },
    register: report,
    collector,
    entries: [fractionalEntry],
  });
  const fractionalParsedPdf = await pdfjs.getDocument({ data: new Uint8Array(fractionalPdf) }).promise;
  const fractionalPdfText = (await fractionalParsedPdf.getPage(1).then((page) => page.getTextContent()))
    .items.map((item) => item.str).join(' ');
  assert.match(fractionalPdfText, /0\.01/);
  assert.match(fractionalPdfText, /0\.5/);
  const fractionalExcel = await mccExcelService.generateFarmerPeriodRegisterExcel({
    org: { orgName: 'Test MCC' },
    register: report,
    collector,
    entries: [fractionalEntry],
  });
  const fractionalWorkbook = XLSX.read(fractionalExcel, { type: 'buffer' });
  const fractionalRows = XLSX.utils.sheet_to_json(fractionalWorkbook.Sheets['Farmer Period Register'], { header: 1 });
  assert.equal(fractionalRows[11][10], fractionalAmounts.transportAmount);
  assert.equal(fractionalRows[11][14], fractionalAmounts.ejoheza);
  assert.equal(fractionalRows[11][15], fractionalAmounts.netPayable);
  const periodicRegister = fs.readFileSync(path.join(root, 'components/mcc/mcc-periodic-register.tsx'), 'utf8');
  assert.match(periodicRegister, /calculateFarmerPeriodAmounts\(entry\)/);
  assert.match(periodicRegister, /maximumFractionDigits: 2/);
  assert.doesNotMatch(periodicRegister, /Collector bonus \(separate from farmer deductions and transport\)/);
});

test('Mode B finalized reports consolidate immutable period snapshots without current-roster reassignment', async () => {
  function finalizedRegister(milkQuantity, igipande) {
    const grossAmount = milkQuantity * 400;
    const ejoheza = milkQuantity * 50;
    const transportAmount = milkQuantity * 2;
    return {
      mccCollectorId: 7,
      collectorName: 'Collector Seven',
      snapshotData: {
        entries: [{
          mcc_farmer_id: 42,
          farmer_code: 'F-42',
          farmer_name: 'Historical Farmer',
          milk_quantity: milkQuantity,
          milk_price: 400,
          gross_amount: grossAmount,
          transport_rate_per_liter: 2,
          transport_amount: transportAmount,
          ejoheza,
          igipande,
          avance: 0,
          ibindi: 0,
          net_payable: grossAmount - ejoheza - igipande - transportAmount,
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
  assert.equal(firstHalf.farmers[0].transportAmount, 16);
  assert.equal(firstHalf.collectors[0].transportCreditAmount, 16);
  assert.equal(firstHalf.totalFarmerTransport, 16);
  assert.equal(firstHalf.farmers[0].otherDeductionsAmount, 200);
  assert.equal(firstHalf.farmers[0].netAmount, 2584);
  assert.equal(firstHalf.totalEjoheza, 0);
  assert.equal(firstHalf.totalDeductions, 0);

  const firstHalfPdf = await mccPdfService.render15DayAccountingReport({
    org: { orgName: 'Test MCC' },
    period: firstHalf,
    summary: firstHalf,
  });
  const firstHalfPdfText = await extractPdfText(firstHalfPdf);
  assert.match(firstHalfPdfText, /FARMER PERIOD ACCOUNTING/);
  assert.match(firstHalfPdfText, /Historical Farmer/);
  assert.match(firstHalfPdfText, /3,200/);
  assert.match(firstHalfPdfText, /400/);
  assert.match(firstHalfPdfText, /2,584/);
  assert.match(firstHalfPdfText, /Transport deducted from farmers and credited separately from Collector payroll/);
  assert.match(firstHalfPdfText, /Collector Seven: 16 RWF/);

  const distributionPdf = await mccPdfService.renderConsolidatedFarmerDistribution({
    org: { orgName: 'Test MCC' },
    period: firstHalf,
    farmers: firstHalf.farmers,
  });
  const distributionPdfText = await extractPdfText(distributionPdf);
  assert.match(distributionPdfText, /Ibindi Bikurwamo/);
  assert.match(distributionPdfText, /200/);

  const firstHalfExcel = await mccExcelService.generate15DaySummaryExcel({
    org: { orgName: 'Test MCC' },
    period: firstHalf,
    summary: firstHalf,
  });
  const firstHalfWorkbook = XLSX.read(firstHalfExcel, { type: 'buffer' });
  const farmerAccountingRows = XLSX.utils.sheet_to_json(firstHalfWorkbook.Sheets['Farmer Accounting'], { header: 1 });
  assert.ok(farmerAccountingRows.some((row) => row[0] === 'Farmer gross (RWF):' && row[1] === 3200));
  assert.ok(farmerAccountingRows.some((row) => row[0] === 'Farmer Ejoheza (RWF):' && row[1] === 400));
  assert.ok(farmerAccountingRows.some((row) => row[0] === 'Transport deducted from farmers (RWF):' && row[1] === 16));
  assert.ok(farmerAccountingRows.some((row) => row[0] === 'Transport credited to Collectors, separate from payroll (RWF):' && row[1] === 16));
  assert.ok(farmerAccountingRows.some((row) => row[0] === 'Farmer total deductions (RWF):' && row[1] === 616));
  assert.ok(farmerAccountingRows.some((row) => row[0] === 'Farmer net payable (RWF):' && row[1] === 2584));
  assert.ok(farmerAccountingRows.some((row) => row[0] === 'Collector Seven' && row[2] === 16));
  const collectorPayrollRows = XLSX.utils.sheet_to_json(firstHalfWorkbook.Sheets['15-Day Summary'], { header: 1 });
  assert.ok(collectorPayrollRows.some((row) => row[0] === 'Agaciro Mbisi Yose (Total Gross Value RWF):' && row[1] === firstHalf.totalGross));

  const consolidatedWorkbookBuffer = await mccExcelService.generateOverallCollectorsExcel({
    org: { orgName: 'Test MCC' },
    period: firstHalf,
    collectors: [{ id: 7, collectorId: 7, collectorName: 'Collector Seven' }],
    farmers: firstHalf.farmers,
  });
  const consolidatedWorkbook = XLSX.read(consolidatedWorkbookBuffer, { type: 'buffer' });
  const consolidatedFarmerRows = XLSX.utils.sheet_to_json(
    consolidatedWorkbook.Sheets['All Farmers by Collector'],
    { header: 1 }
  );
  assert.ok(consolidatedFarmerRows[4].includes('Ibindi Bikurwamo (Other Ded RWF)'));
  assert.ok(consolidatedFarmerRows.some((row) => row.includes(200)));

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
  assert.equal(monthly.farmers[0].transportAmount, 20);
  assert.equal(monthly.farmers[0].deductionsAmount, 720);
  assert.equal(monthly.farmers[0].netAmount, 3280);
  assert.equal(monthly.farmers[0].period1TransportAmount, 16);
  assert.equal(monthly.farmers[0].period2TransportAmount, 4);
  assert.equal(monthly.collectors[0].transportCreditAmount, 20);
  assert.equal(monthly.totalFarmerTransport, 20);
  assert.equal(monthly.totalCollectorTransportCredits, 20);
  assert.equal(monthly.totalFarmerVolume, 10);
  assert.equal(monthly.totalEjoheza, 0);
  assert.equal(monthly.totalDeductions, 0);
  assert.deepEqual(monthly.farmerRegisterPeriods, { firstHalfFinalized: true, secondHalfFinalized: true });
  assert.equal(monthly.farmerRegistersComplete, true);
  assert.equal(monthly.totalFarmerVolume, 10);
  assert.equal(monthly.totalFarmerGross, 4000);
  assert.equal(monthly.totalFarmerEjoheza, 500);
  assert.equal(monthly.totalFarmerTransport, 20);
  assert.equal(monthly.totalFarmerDeductions, 720);
  assert.equal(monthly.totalFarmerNet, 3280);

  const monthlyPdf = await mccPdfService.renderMonthlyAccountingReport({
    org: { orgName: 'Test MCC' }, year: 2026, month: 11, monthly,
  });
  const monthlyPdfText = await extractPdfText(monthlyPdf);
  assert.match(monthlyPdfText, /Collector Seven: 20 RWF/);
  assert.match(monthlyPdfText, /3,280/);

  const monthlyExcel = await mccExcelService.generateMonthlySummaryExcel({
    org: { orgName: 'Test MCC' }, year: 2026, month: 11, monthly,
  });
  const monthlyWorkbook = XLSX.read(monthlyExcel, { type: 'buffer' });
  const monthlyFarmerRows = XLSX.utils.sheet_to_json(
    monthlyWorkbook.Sheets['Monthly Beneficiaries'], { header: 1 }
  );
  assert.ok(monthlyFarmerRows.some((row) => row[0] === 'Transport credited to Collectors, separate from payroll (RWF):' && row[1] === 20));
  assert.ok(monthlyFarmerRows.some((row) => row[0] === 'Collector Seven' && row[2] === 20));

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
  const partialMonthlyPdfText = await extractPdfText(partialPdf);
  assert.match(partialMonthlyPdfText, /PERIOD 1: FINALIZED/);
  assert.match(partialMonthlyPdfText, /PERIOD 2: NOT FINALIZED/);
  assert.match(partialMonthlyPdfText, /Historical Farmer/);
  assert.match(partialMonthlyPdfText, /3,200/);
  assert.match(partialMonthlyPdfText, /2,584/);

  const partialMonthlyExcel = await mccExcelService.generateMonthlySummaryExcel({
    org: { orgName: 'Test MCC' },
    year: 2026,
    month: 11,
    monthly: partialMonthly,
  });
  const partialMonthlyWorkbook = XLSX.read(partialMonthlyExcel, { type: 'buffer' });
  const monthlyRows = XLSX.utils.sheet_to_json(partialMonthlyWorkbook.Sheets['Monthly Consolidation'], { header: 1 });
  assert.ok(monthlyRows.some((row) => row[0] === 'Farmer register Period 2 (16–end):' && row[1] === 'Not finalized'));
  const partialMonthlyFarmerRows = XLSX.utils.sheet_to_json(partialMonthlyWorkbook.Sheets['Monthly Beneficiaries'], { header: 1 });
  assert.ok(partialMonthlyFarmerRows.some((row) => row[0] === 'Farmer total deductions (RWF):' && row[1] === 616));
  assert.ok(partialMonthlyFarmerRows.some((row) => row[0] === 'Farmer net payable (RWF):' && row[1] === 2584));

  const draftOnlySummary = {
    settings: { accountingMode: 'MODE_B' },
    collectors: [],
    farmerRegistersFinalized: false,
    farmers: [{ farmerName: 'Draft Farmer Must Not Export', totalLiters: 99, grossAmount: 999 }],
  };
  const draftPdf = await mccPdfService.render15DayAccountingReport({
    org: { orgName: 'Test MCC' },
    period: firstHalf,
    summary: draftOnlySummary,
  });
  assert.doesNotMatch(await extractPdfText(draftPdf), /Draft Farmer Must Not Export/);
  const draftExcel = await mccExcelService.generate15DaySummaryExcel({
    org: { orgName: 'Test MCC' },
    period: firstHalf,
    summary: draftOnlySummary,
  });
  const draftWorkbook = XLSX.read(draftExcel, { type: 'buffer' });
  const draftFarmerRows = XLSX.utils.sheet_to_json(draftWorkbook.Sheets['Farmer Accounting'], { header: 1 });
  assert.equal(draftFarmerRows.some((row) => row.includes('Draft Farmer Must Not Export')), false);

  await assert.rejects(
    mccService.getPeriodSummary({
      ownerUserId: 99,
      periodType: 'first-half',
      year: 2026,
      month: 11,
      repository: {
        ...mockRepo,
        listFinalizedFarmerPeriodRegisters: async () => [
          finalizedRegister(8, 200),
          { ...finalizedRegister(2, 0), mccCollectorId: 8, collectorName: 'Other Collector' },
        ],
      },
    }),
    (error) => error.code === 'MCC_FINALIZED_FARMER_ASSIGNMENT_CONFLICT' && error.statusCode === 409
  );
});
