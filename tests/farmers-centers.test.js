const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Farmers = require('../lib/services/farmer-service.js');
const Centers = require('../lib/services/collection-center-service.js');
const DomainRepository = require('../lib/repositories/domainRepository.js');
const { createSessionToken, verifySessionToken } = require('../lib/security/session.js');

const owner = { id: 42, role: 'user' };
const currentFarmer = {
  id: 7,
  name: 'A Farmer',
  location: 'North Site',
  phone: '0788000000',
  nationalId: 'N-42',
  accountNumber: 'ACC-42',
  cowType: 'Friesian',
  collectionCenter: 'North Site',
};

test('farmer registration requires a name, ignores Umudugudu payloads, and rejects invalid fields', () => {
  assert.throws(() => Farmers.normalizeFarmerInput({ name: ' ' }, { create: true }), /name is required/i);
  assert.throws(() => Farmers.normalizeFarmerInput({ name: 'Name', phone: 123 }, { create: true }), /phone must be a string/i);
  const normalized = Farmers.normalizeFarmerInput({ name: ' Name ', location: 'North' }, { create: true });
  assert.equal(normalized.name, 'Name');
  assert.equal(Object.hasOwn(normalized, 'location'), false);
});

test('farmer creation resolves a selected center id to the canonical center name and preserves server-side ownership', async () => {
  let captured;
  const created = await Farmers.createFarmer({
    ownerUserId: owner.id,
    input: {
      name: 'Test Farmer',
      location: 'Kigali',
      collectionCenter: 'Cyumba',
      collectionCenterId: 7,
      phone: '0788123456',
    },
    repository: {
      createFarmer: async (args) => {
        captured = args;
        return {
          id: 99,
          name: args.input.name,
          location: args.input.location,
          collectionCenter: args.input.collectionCenter,
          ownerUserId: args.ownerUserId,
        };
      },
    },
  });

  assert.equal(captured.ownerUserId, owner.id);
  assert.equal(captured.input.collectionCenterId, 7);
  assert.equal(captured.input.collectionCenter, 'Cyumba');
  assert.equal(Object.hasOwn(captured.input, 'location'), false);
  assert.equal(created.collectionCenter, 'Cyumba');
});

test('farmer updates preserve a legacy location without accepting it from the client', async () => {
  let persisted;
  await Farmers.updateFarmer({
    id: currentFarmer.id,
    ownerUserId: owner.id,
    input: { name: 'Updated Farmer', location: 'Client override' },
    repository: {
      getFarmer: async () => currentFarmer,
      updateFarmer: async ({ input }) => { persisted = input; return input; },
    },
  });
  assert.equal(persisted.location, currentFarmer.location);
});

test('creating a farmer with a selected center remains visible on the next owner-scoped fetch', async () => {
  let persisted;
  const repository = {
    createFarmer: async ({ input, ownerUserId }) => {
      persisted = { id: 99, ownerUserId, ...input };
      return persisted;
    },
    listFarmers: async ({ ownerUserId }) => ({
      data: persisted?.ownerUserId === ownerUserId ? [persisted] : [],
      pageSize: 50,
      nextCursor: null,
      hasMore: false,
    }),
  };

  const created = await Farmers.createFarmer({
    ownerUserId: owner.id,
    input: { name: 'Test Farmer', location: 'Kigali', collectionCenterId: 7, collectionCenter: 'Cyumba' },
    repository,
  });
  const refreshed = await Farmers.listFarmers({ ownerUserId: owner.id, limit: 50, repository });
  const otherOwner = await Farmers.listFarmers({ ownerUserId: 99, limit: 50, repository });

  assert.equal(created.collectionCenterId, 7);
  assert.equal(created.collectionCenter, 'Cyumba');
  assert.equal(refreshed.data[0].id, created.id);
  assert.equal(refreshed.data[0].ownerUserId, owner.id);
  assert.deepEqual(otherOwner.data, []);
});

test('farmer listing enforces bounded server-side keyset pagination and owner scope', async () => {
  assert.deepEqual(Farmers.normalizePaging({ limit: null }), {
    search: '', center: '', cursor: null, limit: 50, sortBy: 'name', sortDirection: 'asc',
  });
  let received;
  const expected = { data: [{ id: 30 }], pageSize: 25, nextCursor: '30', hasMore: true };
  const result = await Farmers.listFarmers({
    ownerUserId: owner.id,
    search: 'Mary',
    center: 'North Site',
    cursor: '50',
    limit: '25',
    sortBy: 'id',
    sortDirection: 'desc',
    repository: { listFarmers: async (args) => { received = args; return expected; } },
  });

  assert.equal(result, expected);
  assert.deepEqual(received, { ownerUserId: 42, search: 'Mary', center: 'North Site', cursor: 50, limit: 25, sortBy: 'id', sortDirection: 'desc' });
  assert.deepEqual(Farmers.normalizePaging({ limit: 50 }), {
    search: '', center: '', cursor: null, limit: 50, sortBy: 'name', sortDirection: 'asc',
  });
  await assert.rejects(() => Farmers.listFarmers({ ownerUserId: owner.id, limit: 101, repository: { listFarmers() {} } }), /between 1 and 100/i);
});

test('farmer SQL applies owner, center, search, cursor, and limit as parameters', () => {
  const query = DomainRepository.buildFarmerListQuery({
    ownerUserId: owner.id,
    search: '%_input',
    center: 'North Site',
    cursor: 90,
    limit: 40,
    sortBy: 'id',
    sortDirection: 'desc',
  });

  assert.match(query.text, /owner_user_id = \$1/);
  assert.match(query.text, /LOWER\(BTRIM\(collection_center\)\) = LOWER\(BTRIM\(\$2\)\)/);
  assert.match(query.text, /ILIKE \$3/);
  assert.match(query.text, /id < \$4/);
  assert.match(query.text, /ORDER BY id DESC LIMIT \$5/);
  assert.deepEqual(query.values, [42, 'North Site', '%%_input%', 90, 41]);
  assert.ok(!query.text.includes('%_input'));
});

test('farmer SQL defaults to case-insensitive alphabetical ordering', () => {
  const query = DomainRepository.buildFarmerListQuery({
    ownerUserId: owner.id,
    limit: 40,
  });
  assert.match(query.text, /ORDER BY LOWER\(BTRIM\(COALESCE\(name, ''\)\)\) ASC, id ASC/);
});

test('farmer SQL sorts globally with a stable composite cursor while combining search and center filters', () => {
  const query = DomainRepository.buildFarmerListQuery({
    ownerUserId: owner.id,
    search: 'Mary',
    center: 'North Site',
    cursor: { value: 'miller', id: 17 },
    sortBy: 'name',
    sortDirection: 'asc',
    limit: 25,
  });

  assert.match(query.text, /owner_user_id = \$1/);
  assert.match(query.text, /LOWER\(BTRIM\(collection_center\)\) = LOWER\(BTRIM\(\$2\)\)/);
  assert.match(query.text, /name ILIKE \$3 OR phone ILIKE \$3 OR national_id ILIKE \$3/);
  assert.match(query.text, /LOWER\(BTRIM\(COALESCE\(name, ''\)\)\) > \$4/);
  assert.match(query.text, /id > \$5/);
  assert.match(query.text, /ORDER BY LOWER\(BTRIM\(COALESCE\(name, ''\)\)\) ASC, id ASC LIMIT \$6/);
  assert.deepEqual(query.values, [owner.id, 'North Site', '%Mary%', 'miller', 17, 26]);
});

test('farmer service validates sort-aware cursors against the active field and direction', () => {
  const cursor = `s1.${Buffer.from(JSON.stringify({ sortBy: 'name', sortDirection: 'asc', value: 'Miller', id: 17 }), 'utf8').toString('base64url')}`;
  assert.deepEqual(Farmers.normalizePaging({ sortBy: 'name', sortDirection: 'asc', cursor, limit: 50 }), {
    search: '', center: '', cursor: { value: 'Miller', id: 17 }, limit: 50, sortBy: 'name', sortDirection: 'asc',
  });
  assert.throws(() => Farmers.normalizePaging({ sortBy: 'name', sortDirection: 'desc', cursor, limit: 50 }), /invalid farmer list cursor/i);
});

test('collector farmer refetch returns owned farmers when no Dairy assignment exists', async () => {
  const calls = [];
  const result = await DomainRepository.listFarmers({
    ownerUserId: owner.id,
    collectorUserId: owner.id,
    search: '',
    center: '',
    cursor: null,
    limit: 50,
  }, async (text, values) => {
    calls.push({ text, values });
    if (text.includes('FROM collector_assignments')) return { rows: [] };
    return { rows: [{ id: 7, owner_user_id: owner.id }] };
  });

  assert.deepEqual(result.data.map((farmer) => farmer.id), [7]);
  assert.match(calls[1].text, /owner_user_id = \$1/);
  assert.doesNotMatch(calls[1].text, /collector_user_id =/);
  assert.deepEqual(calls[1].values, [owner.id, 51]);
});

test('collector farmer refetch combines owned and linked Dairy farmers without crossing owners', async () => {
  let listQuery;
  const result = await DomainRepository.listFarmers({
    ownerUserId: 77,
    collectorUserId: 77,
    search: '',
    center: '',
    cursor: null,
    limit: 50,
  }, async (text, values) => {
    if (text.includes('FROM collector_assignments')) return { rows: [{ dairy_user_id: 42 }] };
    listQuery = { text, values };
    return { rows: [{ id: 7, owner_user_id: 77 }, { id: 8, owner_user_id: 42, collector_user_id: 77 }] };
  });

  assert.deepEqual(result.data.map((farmer) => farmer.id), [7, 8]);
  assert.match(listQuery.text, /owner_user_id = \$1 OR \(owner_user_id = \$2 AND collector_user_id = \$3\)/);
  assert.deepEqual(listQuery.values, [77, 42, 77, 51]);
});

test('collector cannot list a different Dairy account without its assignment', async () => {
  await assert.rejects(() => DomainRepository.listFarmers({
    ownerUserId: 99,
    collectorUserId: 77,
    search: '',
    center: '',
    cursor: null,
    limit: 50,
  }, async () => ({ rows: [] })), (error) => error.statusCode === 403);
});

test('collector farmer assignments accept only sites owned by the authenticated Collector', async () => {
  let listQuery;
  await DomainRepository.listCollectorCenters(77, async (text, values) => {
    listQuery = { text, values };
    return { rows: [{ id: 5, name: 'North', owner_user_id: 42 }] };
  });
  assert.match(listQuery.text, /collector_assignments/);
  assert.deepEqual(listQuery.values, [77]);

  const contextCalls = [];
  const context = await DomainRepository.resolveFarmerContext({
    ownerUserId: 77,
    collectionCenterId: 5,
    client: {
      query: async (text, values) => {
        contextCalls.push({ text, values });
        if (text.includes('FROM users')) return { rows: [{ id: 77, account_type: 'COLLECTOR', account_status: 'active' }] };
        return { rows: [{ id: 5, name: 'North', owner_user_id: 77 }] };
      },
    },
  });
  assert.equal(context.collectionCenter, 'North');
  assert.match(contextCalls[1].text, /id = \$1 AND owner_user_id = \$2/);
  assert.deepEqual(contextCalls[1].values, [5, 77]);

  await assert.rejects(() => DomainRepository.resolveFarmerContext({
    ownerUserId: 77,
    collectionCenterId: 6,
    client: {
      query: async (text) => text.includes('FROM users')
        ? { rows: [{ id: 77, account_type: 'COLLECTOR', account_status: 'active' }] }
        : { rows: [] },
    },
  }), (error) => error.code === 'COLLECTION_CENTER_ORGANIZATION_MISMATCH');
});

test('Collector farmer creation requires a site instead of guessing from location', async () => {
  await assert.rejects(() => DomainRepository.resolveFarmerContext({
    ownerUserId: owner.id,
    requestedCenter: null,
    requireCollectorCenter: true,
    client: {
      query: async (text) => text.includes('FROM users')
        ? { rows: [{ id: owner.id, account_type: 'COLLECTOR', account_status: 'active' }] }
        : { rows: [] },
    },
  }), (error) => error.statusCode === 400 && error.code === 'COLLECTION_CENTER_REQUIRED');
});

test('editing farmer center preserves the selected center ID and other farmer fields', async () => {
  let update;
  const repository = {
    getFarmer: async () => currentFarmer,
    updateFarmer: async (args) => { update = args; return args.input; },
  };
  const updated = await Farmers.updateFarmer({
    id: currentFarmer.id,
    ownerUserId: owner.id,
    input: { name: currentFarmer.name, location: currentFarmer.location, phone: currentFarmer.phone, collectionCenterId: '12', collectionCenter: 'South Site' },
    repository,
  });

  assert.equal(update.ownerUserId, owner.id);
  assert.equal(updated.collectionCenterId, 12);
  assert.equal(updated.collectionCenter, 'South Site');
  assert.equal(updated.phone, currentFarmer.phone);
});

test('collector scope resolves the assigned dairy before farmer filtering', async () => {
  const scope = await DomainRepository.resolveCollectorScope({
    collectorUserId: 77,
    client: {
      query: async (text, values) => {
        assert.match(text, /collector_assignments/);
        assert.match(text, /revoked_at IS NULL/);
        assert.deepEqual(values, [77]);
        return { rows: [{ dairy_user_id: 42 }] };
      },
    },
  });

  assert.equal(scope.ownerUserId, 42);
  assert.equal(scope.collectorUserId, 77);
});

test('farmer detail and center resolution queries are constrained by the authenticated owner', async () => {
  let detailQuery;
  await DomainRepository.getFarmer(7, owner.id, {
    query: async (text, values) => { detailQuery = { text, values }; return { rows: [] }; },
  });
  assert.match(detailQuery.text, /WHERE id = \$1 AND owner_user_id = \$2/);
  assert.deepEqual(detailQuery.values, [7, 42]);

  const statements = [];
  await assert.rejects(() => DomainRepository.resolveFarmerContext({
    ownerUserId: owner.id,
    requestedCenter: 'Foreign Center',
    client: {
      query: async (text, values) => {
        statements.push({ text, values });
        if (text.includes('FROM users')) return { rows: [{ id: 42, account_type: 'COLLECTOR', account_status: 'active' }] };
        return { rows: [] };
      },
    },
  }), (error) => error.code === 'COLLECTION_CENTER_ORGANIZATION_MISMATCH');
  assert.match(statements[1].text, /owner_user_id = \$1/);
  assert.match(statements[1].text, /LOWER\(BTRIM\(\$2\)\)/);
  assert.doesNotMatch(statements[1].text, /collector_assignments/);
  assert.deepEqual(statements[1].values, [42, 'Foreign Center']);
});

test('farmer creation does not synthesize blank daily milk records', async () => {
  const statements = [];
  const farmer = await DomainRepository.createFarmer({
    input: { name: 'A Farmer', location: 'Kigali', collectionCenterId: 7, collectionCenter: 'North Site' },
    ownerUserId: owner.id,
    actorId: owner.id,
    poolProvider: () => ({
      connect: async () => ({
        query: async (text) => {
          statements.push(text);
          if (text.includes('FROM users')) return { rows: [{ id: owner.id, account_type: 'COLLECTOR', account_status: 'active' }] };
          if (text.includes('FROM collection_centers')) return { rows: [{ id: 7, name: 'North Site', owner_user_id: owner.id }] };
          if (text.includes('INSERT INTO farmers')) return { rows: [{ id: 88, name: 'A Farmer', owner_user_id: owner.id, location: 'Kigali', collectionCenter: 'North Site' }] };
          return { rows: [] };
        },
        release() {},
      }),
    }),
  });

  assert.equal(farmer.id, 88);
  assert.equal(farmer.owner_user_id, owner.id);
  assert.ok(!statements.some((statement) => /INSERT INTO milk_records/i.test(statement)));
});

test('phone-only farmer edits preserve all other fields and stay owner scoped', async () => {
  let update;
  const repository = {
    getFarmer: async (id, ownerUserId) => ownerUserId === owner.id ? currentFarmer : null,
    updateFarmer: async (args) => { update = args; return args.input; },
  };
  const updated = await Farmers.updateFarmer({
    id: 7,
    ownerUserId: owner.id,
    input: { phone: '0788111222' },
    repository,
  });

  assert.equal(update.ownerUserId, owner.id);
  assert.equal(updated.phone, '0788111222');
  assert.equal(updated.name, currentFarmer.name);
  assert.equal(updated.nationalId, currentFarmer.nationalId);
  await Farmers.updateFarmer({
    id: 7,
    ownerUserId: owner.id,
    input: { collection_center: 'South Site' },
    repository,
  });
  assert.equal(update.input.collectionCenter, 'South Site');
  assert.equal(await Farmers.updateFarmer({ id: 7, ownerUserId: 99, input: { phone: '1' }, repository }), null);
});

test('farmer update accepts the primary phone and preserves existing collector and center relationships', async () => {
  let persisted;
  const farmer = { ...currentFarmer, collectorUserId: 77 };
  const updated = await Farmers.updateFarmer({
    id: farmer.id,
    ownerUserId: owner.id,
    input: { name: farmer.name, phone: '0788999000' },
    repository: {
      getFarmer: async (id, ownerUserId) => id === farmer.id && ownerUserId === owner.id ? farmer : null,
      updateFarmer: async (args) => { persisted = args; return { ...farmer, ...args.input }; },
    },
  });

  assert.equal(updated.phone, '0788999000');
  assert.equal(persisted.input.collectionCenter, farmer.collectionCenter);
  assert.equal(persisted.input.collectorUserId, undefined);
  assert.equal(persisted.ownerUserId, owner.id);
});

test('farmer update rejects invalid input and translates database constraints into useful errors', async () => {
  const repository = {
    getFarmer: async () => currentFarmer,
    updateFarmer: async () => { throw Object.assign(new Error('duplicate key'), { code: '23505', constraint: 'uq_farmers_owner_name' }); },
  };

  await assert.rejects(
    () => Farmers.updateFarmer({ id: 7, ownerUserId: owner.id, input: { phone: 123 }, repository }),
    /phone must be a string/i
  );
  await assert.rejects(
    () => Farmers.updateFarmer({ id: 7, ownerUserId: owner.id, input: { name: 'Renamed Farmer' }, repository }),
    (error) => error.statusCode === 409 && /already exists for this account/i.test(error.message)
  );

  const duplicateNumberRepo = {
    getFarmer: async () => currentFarmer,
    updateFarmer: async () => { throw Object.assign(new Error('duplicate key'), { code: '23505', constraint: 'uq_farmers_owner_farmer_number' }); },
  };
  await assert.rejects(
    () => Farmers.updateFarmer({ id: 7, ownerUserId: owner.id, input: { farmerNumber: 42 }, repository: duplicateNumberRepo }),
    (error) => error.statusCode === 409 && /Iyi nimero irasanzwe ikoreshwa/i.test(error.message)
  );
});

test('farmer SQL update is owner scoped, keeps collector links, and writes the existing audit trail', async () => {
  const statements = [];
  const existing = { ...currentFarmer, id: 7, owner_user_id: owner.id, collectorUserId: 77 };
  const client = {
    query: async (text, values = []) => {
      statements.push({ text, values });
      if (text.includes('FROM farmers WHERE id = $1 AND owner_user_id = $2')) return { rows: [existing] };
      if (text.includes('FROM users WHERE id = $1')) return { rows: [{ id: owner.id, account_type: 'COLLECTOR', account_status: 'active' }] };
      if (text.includes('FROM collection_centers') && text.includes('LOWER(BTRIM(name))')) return { rows: [{ id: 8, name: 'North Site', owner_user_id: owner.id }] };
      if (text.includes('UPDATE farmers SET')) return { rows: [{ ...existing, phone: values[2] }] };
      return { rows: [] };
    },
    release() {},
  };
  const updated = await DomainRepository.updateFarmer({
    id: 7,
    input: { name: currentFarmer.name, location: currentFarmer.location, phone: '0788777666', nationalId: currentFarmer.nationalId, accountNumber: currentFarmer.accountNumber, cowType: currentFarmer.cowType },
    ownerUserId: owner.id,
    actorId: owner.id,
    poolProvider: () => ({ connect: async () => client }),
  });
  const update = statements.find(({ text }) => text.includes('UPDATE farmers SET'));
  const audit = statements.find(({ text }) => text.includes('INSERT INTO audit_logs'));

  assert.equal(updated.phone, '0788777666');
  assert.match(update.text, /WHERE id = \$10 AND owner_user_id = \$11/);
  assert.match(update.text, /collector_user_id = CASE WHEN \$8::boolean THEN \$9 ELSE collector_user_id END/);
  assert.equal(update.values[7], false);
  assert.equal(update.values[8], null);
  assert.match(audit.text, /entity_type, entity_id, action, details, changed_by, owner_user_id/);
  assert.equal(audit.values[4], owner.id);
  assert.equal(audit.values[5], owner.id);
});

test('center configuration retains collection windows and validates price and time ordering', () => {
  assert.deepEqual(Centers.normalizeConfig({}, { creating: true }), {
    pricePerLiter: 0,
    transportRatePerLiter: 0,
    morningStart: '06:30:00',
    morningEnd: '09:00:00',
    eveningStart: '17:30:00',
    eveningEnd: '19:00:00',
  });
  assert.throws(() => Centers.normalizeConfig({ pricePerLiter: 0 }), /Invalid price per liter/i);
  assert.throws(() => Centers.normalizeConfig({ morningStart: '09:00', morningEnd: '08:00' }), /Morning start/i);
  assert.throws(() => Centers.normalizeConfig({ eveningStart: 'not-time' }), /time format/i);
  assert.equal(Centers.normalizeConfig({ transportRatePerLiter: '10.5' }).transportRatePerLiter, 10.5);
});

test('center create and update carry only authenticated owner identity', async () => {
  const calls = [];
  const repository = {
    createCenter: async (args) => { calls.push(args); return args; },
    updateCenter: async (args) => { calls.push(args); return args; },
  };
  await Centers.createCenter({ ownerUserId: owner.id, accountType: 'COLLECTOR', input: { name: '  North  ', transportRatePerLiter: 20 }, repository });
  await Centers.updateCenter({ id: 3, ownerUserId: owner.id, accountType: 'COLLECTOR', input: { name: 'North Annex', eveningEnd: '19:30', transportRatePerLiter: 25 }, repository });

  assert.equal(calls[0].ownerUserId, 42);
  assert.equal(calls[0].input.name, 'North');
  assert.equal(calls[0].input.transportRatePerLiter, 20);
  assert.equal(calls[1].ownerUserId, 42);
  assert.deepEqual(calls[1].input, { eveningEnd: '19:30:00', transportRatePerLiter: 25, name: 'North Annex' });
});

test('collection center update route imports and enforces the active subscription guard', () => {
  const route = fs.readFileSync(path.join(__dirname, '../app/api/collection-centers/[id]/route.js'), 'utf8');
  assert.match(route, /require\(['"]@\/lib\/security\/subscription-access\.js['"]\)/);
  assert.match(route, /await requireActiveSubscription\(user\)/);
});

test('farmer update route imports and enforces the active subscription guard', () => {
  const route = fs.readFileSync(path.join(__dirname, '../app/api/farmers/[id]/route.js'), 'utf8');
  assert.match(route, /require\(['"]@\/lib\/security\/subscription-access\.js['"]\)/);
  assert.match(route, /await requireActiveSubscription\(user\)/);
});

test('collection-site create and edit persist settings and audit using owner-scoped transactions', async () => {
  const calls = [];
  const client = {
    query: async (text, values = []) => {
      calls.push({ text, values });
      if (text.includes('INSERT INTO collection_centers')) return { rows: [{ id: 5, name: 'North', owner_user_id: owner.id }] };
      if (text.includes('FROM collection_centers')) return { rows: [{ id: 5, name: 'North', owner_user_id: owner.id }] };
      if (text.includes('UPDATE collection_centers')) return { rows: [{ id: 5, name: 'North Annex', owner_user_id: owner.id }] };
      return { rows: [] };
    },
    release() {},
  };
  const poolProvider = () => ({ connect: async () => client });
  const created = await DomainRepository.createCenter({
    ownerUserId: owner.id,
    actorId: owner.id,
    input: { name: 'North', pricePerLiter: 400, transportRatePerLiter: 20, morningStart: '06:30', morningEnd: '09:00', eveningStart: '17:30', eveningEnd: '19:00' },
    poolProvider,
  });
  const updated = await DomainRepository.updateCenter({
    id: 5,
    ownerUserId: owner.id,
    actorId: owner.id,
    input: { name: 'North Annex', transportRatePerLiter: 25 },
    poolProvider,
  });

  assert.equal(created.id, 5);
  assert.equal(updated.name, 'North Annex');
  const insert = calls.find(({ text }) => text.includes('INSERT INTO collection_centers'));
  assert.deepEqual(insert.values, ['North', owner.id, 400, 20, '06:30', '09:00', '17:30', '19:00']);
  const update = calls.find(({ text }) => text.includes('UPDATE collection_centers'));
  assert.match(update.text, /name = \$1/);
  assert.match(update.text, /transport_rate_per_liter = \$2/);
  assert.match(update.text, /WHERE id = \$3 AND owner_user_id = \$4/);
  assert.deepEqual(update.values, ['North Annex', 25, 5, owner.id]);
  const assignments = calls.find(({ text }) => text.includes('UPDATE farmers SET collection_center'));
  assert.match(assignments.text, /owner_user_id = \$2/);
  assert.deepEqual(assignments.values, ['North Annex', owner.id, 'North']);
  assert.equal(calls.filter(({ text }) => text.includes('INSERT INTO audit_logs')).length, 2);
});

test('collection center lookup is scoped to the authenticated owner for edit access', async () => {
  let call;
  const center = await DomainRepository.getCenter(5, owner.id, {
    query: async (text, values) => { call = { text, values }; return { rows: [] }; },
  });
  assert.equal(center, null);
  assert.match(call.text, /WHERE id = \$1 AND owner_user_id = \$2/);
  assert.deepEqual(call.values, [5, owner.id]);
});

test('Collection Center owners can configure only their own Ikigo without Collector transport', async () => {
  const calls = [];
  const repository = {
    createCenter: async (args) => { calls.push(args); return args; },
    updateCenter: async (args) => { calls.push(args); return args; },
  };

  await Centers.createCenter({ ownerUserId: 88, accountType: 'COLLECTION_CENTER', input: { name: 'Latina', pricePerLiter: 400 }, repository });
  await Centers.updateCenter({ id: 2, ownerUserId: 88, accountType: 'COLLECTION_CENTER', input: { pricePerLiter: 425 }, repository });

  assert.equal(calls[0].ownerUserId, 88);
  assert.equal(calls[0].input.name, 'Latina');
  assert.equal(calls[0].input.transportRatePerLiter, 0);
  assert.equal(calls[1].ownerUserId, 88);
  assert.deepEqual(calls[1].input, { pricePerLiter: 425 });
  await assert.rejects(
    () => Centers.updateCenter({ id: 2, ownerUserId: 88, accountType: 'COLLECTION_CENTER', input: { transportRatePerLiter: 25 }, repository }),
    (error) => error.statusCode === 403 && error.code === 'DAIRY_TRANSPORT_FORBIDDEN'
  );
});

test('farmer deletion requires a reason before any data is changed', async () => {
  const statements = [];
  const pool = {
    connect: async () => ({
      query: async (text, values = []) => {
        statements.push({ text, values });
        if (text.includes('FROM farmers WHERE id = $1 AND owner_user_id = $2')) {
          return { rows: [{ ...currentFarmer, owner_user_id: owner.id }] };
        }
        if (text.includes('has_historical_records')) return { rows: [{ has_historical_records: true }] };
        return { rows: [] };
      },
      release() {},
    }),
  };

  await assert.rejects(
    () => DomainRepository.deleteFarmer({ id: 7, ownerUserId: owner.id, actorId: owner.id, poolProvider: () => pool }),
    (error) => error.code === 'FARMER_DELETE_REASON_REQUIRED' && error.statusCode === 400
  );
  assert.equal(statements.some(({ text }) => text.includes('DELETE FROM farmers')), false);
  assert.equal(statements.some(({ text }) => text.includes('ROLLBACK')), true);
});

test('accessible center loading uses the authenticated Collector scope', async () => {
  let received;
  const collectorCenters = [{ id: 5, owner_user_id: owner.id, name: 'North' }];
  const repository = {
    listCollectorCenters: async (collectorUserId) => { received = ['collector', collectorUserId]; return collectorCenters; },
    listCenters: async (ownerUserId) => { received = ['owner', ownerUserId]; return []; },
  };

  assert.equal(await Centers.listAccessibleCenters({ ownerUserId: owner.id, accountType: 'COLLECTOR', repository }), collectorCenters);
  assert.deepEqual(received, ['collector', owner.id]);
  await Centers.listAccessibleCenters({ ownerUserId: 88, accountType: 'COLLECTION_CENTER', repository });
  assert.deepEqual(received, ['owner', 88]);
});

test('price history accepts positive prices and resolves the owner default center', async () => {
  let args;
  const result = await Centers.addPrice({
    ownerUserId: owner.id,
    input: { pricePerLiter: 415 },
    today: '2026-10-01',
    repository: {
      listCenters: async (ownerUserId) => [{ id: 5, owner_user_id: ownerUserId }],
      addCenterPrice: async (value) => { args = value; return value; },
    },
  });
  assert.equal(result.input.collectionCenterId, 5);
  assert.equal(args.input.effectiveDate, '2026-10-01');
  await assert.rejects(() => Centers.addPrice({ ownerUserId: owner.id, input: { pricePerLiter: 0 }, repository: {} }), /Invalid price/i);
});

test('signed sessions reject tampering and expose a numeric user identity', () => {
  process.env.SESSION_SECRET = 'test-session-secret-with-more-than-thirty-two-characters';
  const token = createSessionToken({ id: owner.id, role: owner.role });
  assert.deepEqual(verifySessionToken(token), { id: owner.id, role: owner.role, exp: verifySessionToken(token).exp });
  assert.equal(verifySessionToken(`${token}x`), null);
});


test('Aborozi directory extracts real farmer fields, filter controls, and responsive actions', () => {
  const workspace = fs.readFileSync(path.join(__dirname, '..', 'app', 'workspace.tsx'), 'utf8');
  const farmersComponent = fs.readFileSync(path.join(__dirname, '..', 'components', 'views', 'farmers-view.tsx'), 'utf8');
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app', 'globals.css'), 'utf8');

  assert.match(farmersComponent, /farmerNumberShort/);
  assert.match(farmersComponent, /columnName/);
  assert.match(farmersComponent, /columnPhone/);
  assert.match(farmersComponent, /accountNationalId/);
  assert.match(farmersComponent, /assignedCollectors/);
  assert.match(farmersComponent, /onOpenHistory/);
  assert.match(farmersComponent, /onOpenIfishi/);
  assert.match(farmersComponent, /collectorFilter/);
  assert.doesNotMatch(farmersComponent, /farmer-status-active|>Active</);

  assert.match(workspace, /selectedCollectorId: sanitizeQueryParam\(farmerCollectorFilter\)/);
  assert.match(workspace, /<FarmersView/);
  assert.match(styles, /\.farmers-desktop-table tbody tr:hover/);
  assert.match(styles, /\.farmers-desktop-table thead th \{ position: sticky;/);
  assert.match(styles, /\.farmer-mobile-card/);
  assert.match(styles, /0 8px 24px -4px rgba\(22, 129, 171, 0\.08\)/);
});

test('Abacunda page implements Link Collector card and Executive Roster with mobile support', () => {
  const workspace = fs.readFileSync(path.join(__dirname, '..', 'app', 'workspace.tsx'), 'utf8');
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app', 'globals.css'), 'utf8');
  const centersView = workspace.slice(workspace.indexOf('const renderCenters'), workspace.indexOf('const renderFarmerHistory'));

  assert.match(centersView, /link-collector-card/);
  assert.match(centersView, /linkCollector/);
  assert.match(centersView, /collectors-executive-table/);
  assert.match(centersView, /collector-work-id-badge/);
  assert.match(centersView, /openAbacundaIfishi/);
  assert.match(centersView, /unlinkCollector/);
  assert.match(styles, /\.collectors-executive-table/);
  assert.match(styles, /\.collectors-mobile-roster/);
  assert.match(styles, /\.collector-work-id-badge/);
});
