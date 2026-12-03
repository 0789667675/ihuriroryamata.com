const { query } = require('../postgres.js');
const { mapDeduction } = require('./deductionRepository.js');
const { mapRow: mapCollectorRow } = require('./collectorMilkRepository.js');

const EJOHEZA_RATE_RWF_PER_LITER = 50;

const formatDateKey = (value) => {
  if (!(value instanceof Date)) return String(value).slice(0, 10);
  const pad = (part) => String(part).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
};

const normalizeAccountingHistory = (history = [], { rangeStart = null, rangeEnd = null } = {}) => {
  const exclusions = [];
  const farmerSnapshots = [];
  const collectorSnapshots = [];
  for (const record of history) {
    const periodStart = formatDateKey(record.period_start || record.periodStart);
    const periodEnd = formatDateKey(record.period_end || record.periodEnd);
    const details = typeof record.details === 'string' ? JSON.parse(record.details) : (record.details || {});
    const collectorUserId = record.collector_user_id ?? record.collectorUserId ?? null;
    const farmerId = record.farmer_id ?? record.farmerId ?? null;
    exclusions.push({
      historyType: record.history_type || record.historyType || null,
      periodStart,
      periodEnd,
      collectorUserId: collectorUserId == null ? null : Number(collectorUserId),
      farmerId: farmerId == null ? null : Number(farmerId),
    });
    const snapshotCoversFullPeriod = (!rangeStart || periodStart >= rangeStart)
      && (!rangeEnd || periodEnd <= rangeEnd);
    if ((record.history_type === 'closure' || record.historyType === 'closure') && snapshotCoversFullPeriod) {
      for (const snapshot of details.farmerEjoheza || []) {
        farmerSnapshots.push({
          farmerId: Number(snapshot.farmerId),
          liters: Math.max(0, Number(snapshot.liters || 0)),
          amount: Math.max(0, Number(snapshot.amount || 0)),
        });
      }
      if (details.collectorEjoheza) {
        collectorSnapshots.push({
          collectorUserId: collectorUserId == null ? null : Number(collectorUserId),
          liters: Math.max(0, Number(details.collectorEjoheza.liters || 0)),
          amount: Math.max(0, Number(details.collectorEjoheza.amount || 0)),
        });
      }
    }
  }
  return { exclusions, farmerSnapshots, collectorSnapshots };
};

const activeAssignmentCondition = (farmerAlias = 'f') => `EXISTS (
  SELECT 1 FROM collector_assignments ca
  WHERE ca.dairy_user_id = ${farmerAlias}.owner_user_id
    AND ca.collector_user_id = ${farmerAlias}.collector_user_id
    AND ca.revoked_at IS NULL
)`;

const buildFarmerTotalsQuery = ({ ownerUserId, rangeStart, rangeEnd, centerFilter = null, farmerId = null, collectorUserId = null, assignedCollectorOnly = false, ejohezaExclusions = [] }) => {
  const values = [ownerUserId, rangeStart, rangeEnd];
  const farmerConditions = ['f.owner_user_id = $1'];
  if (farmerId) {
    values.push(farmerId);
    farmerConditions.push(`f.id = $${values.length}`);
  }
  if (centerFilter) {
    values.push(centerFilter);
    farmerConditions.push(`LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location))) = LOWER(BTRIM($${values.length}))`);
  }
  if (collectorUserId) {
    values.push(Number(collectorUserId));
    farmerConditions.push(`f.collector_user_id = $${values.length}`);
  }
  if (assignedCollectorOnly) farmerConditions.push(activeAssignmentCondition('f'));
  const ejohezaExclusionConditions = ejohezaExclusions.map((exclusion) => {
    values.push(exclusion.periodStart, exclusion.periodEnd);
    const conditions = [`mr.date BETWEEN $${values.length - 1}::date AND $${values.length}::date`];
    if (exclusion.collectorUserId != null) {
      values.push(Number(exclusion.collectorUserId));
      conditions.push(`f.collector_user_id = $${values.length}`);
    }
    if (exclusion.farmerId != null) {
      values.push(Number(exclusion.farmerId));
      conditions.push(`f.id = $${values.length}`);
    }
    return `(${conditions.join(' AND ')})`;
  });
  const ejohezaEligibleFilter = ejohezaExclusionConditions.length
    ? `NOT (${ejohezaExclusionConditions.join(' OR ')})`
    : 'TRUE';
  const validVolume = 'COALESCE(mr.valid_volume_liters, mr.volume_liters, 0)';
  const historicalPrice = 'COALESCE(NULLIF(mr.price_per_liter, 0), ccp.price_per_liter, NULLIF(cc.price_per_liter, 0), 400)';
  const historicalAmount = `COALESCE(NULLIF(mr.valid_amount, 0), CASE
    WHEN mr.amount > 0 AND ${validVolume} = COALESCE(mr.original_volume_liters, mr.volume_liters, 0) THEN mr.amount
    ELSE ${validVolume} * ${historicalPrice} END)`;
  const sql = `SELECT f.id AS "farmerId", f.name AS "farmerName", f.location AS village,
      f.phone, f.national_id AS "nationalId", f.account_number AS "accountNumber",
      f.collection_center AS "collectionCenter", f.collector_user_id AS "collectorUserId",
      COALESCE(m.total_morning, 0) AS "totalMorning",
      COALESCE(m.total_evening, 0) AS "totalEvening",
      COALESCE(m.total_volume, 0) AS "totalVolume",
      COALESCE(m.ejoheza_eligible_volume, 0) AS "ejohezaEligibleVolume",
      COALESCE(m.original_volume, 0) AS "originalVolume",
      COALESCE(m.lost_volume, 0) AS "lostVolume",
      m.gross_amount AS "grossAmount",
      COALESCE(m.priced_volume_amount, 0) AS "pricedVolumeAmount",
      COALESCE(m.unpriced_valid_count, 0) AS "unpricedValidCount",
      COALESCE(m.total_transport, 0) AS "totalTransport",
      COALESCE(m.transport_incomplete_count, 0) AS "transportIncompleteCount",
      COALESCE(d.total_deductions, 0) AS "totalDeductions",
      COALESCE(d.total_other, 0) AS "totalOther",
      COALESCE(d.total_advance, 0) AS "totalAdvance",
      COALESCE(d.total_umwenda, 0) AS "totalUmwenda",
      COALESCE(d.total_igipande, 0) AS "totalIgipande"
    FROM farmers f
    LEFT JOIN LATERAL (
      SELECT SUM(COALESCE(mr.valid_volume_morning, mr.volume_morning)) AS total_morning,
        SUM(COALESCE(mr.valid_volume_evening, mr.volume_evening)) AS total_evening,
        SUM(COALESCE(mr.valid_volume_liters, mr.volume_liters)) AS total_volume,
      COALESCE(SUM(GREATEST(${validVolume}, 0)) FILTER (WHERE ${ejohezaEligibleFilter}), 0) AS ejoheza_eligible_volume,
        SUM(COALESCE(mr.original_volume_liters, mr.volume_liters)) AS original_volume,
        SUM(COALESCE(mr.lost_volume_liters, 0)) AS lost_volume,
        SUM(${historicalAmount}) AS gross_amount,
        SUM(${validVolume} * COALESCE(mr.transport_rate_per_liter, 0)) AS total_transport,
        COUNT(*) FILTER (WHERE ${validVolume} > 0 AND mr.transport_rate_per_liter IS NULL) AS transport_incomplete_count,
        SUM(${validVolume} * ${historicalPrice}) AS priced_volume_amount,
        COUNT(*) FILTER (WHERE ${validVolume} > 0 AND ${historicalAmount} IS NULL) AS unpriced_valid_count
      FROM milk_records mr
      LEFT JOIN collection_centers cc ON cc.owner_user_id = f.owner_user_id
        AND LOWER(BTRIM(cc.name)) = LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location)))
      LEFT JOIN LATERAL (
        SELECT prices.price_per_liter FROM collection_center_prices prices
        WHERE prices.collection_center_id = cc.id AND prices.owner_user_id = f.owner_user_id
          AND prices.effective_date <= mr.date
        ORDER BY prices.effective_date DESC, prices.id DESC LIMIT 1
      ) ccp ON TRUE
      WHERE mr.farmer_id = f.id AND mr.owner_user_id = f.owner_user_id
        AND mr.date BETWEEN $2 AND $3 AND COALESCE(mr.status, 'valid') <> 'cancelled'
    ) m ON TRUE
    LEFT JOIN LATERAL (
      SELECT SUM(d.amount) AS total_deductions,
        SUM(CASE WHEN LOWER(BTRIM(d.type)) = 'other' THEN d.amount ELSE 0 END) AS total_other,
        SUM(CASE WHEN LOWER(BTRIM(d.type)) = 'advance' THEN d.amount ELSE 0 END) AS total_advance,
        SUM(CASE WHEN LOWER(BTRIM(d.type)) = 'umwenda' THEN d.amount ELSE 0 END) AS total_umwenda,
        SUM(CASE WHEN LOWER(BTRIM(d.type)) = 'igipande' THEN d.amount ELSE 0 END) AS total_igipande
      FROM deductions d
      WHERE d.farmer_id = f.id AND d.owner_user_id = f.owner_user_id
        AND d.status = 'Active' AND d.date BETWEEN $2 AND $3
        AND LOWER(BTRIM(d.type)) IN ('other', 'advance', 'umwenda', 'igipande')
    ) d ON TRUE
    WHERE ${farmerConditions.join(' AND ')}
    ORDER BY COALESCE(m.total_volume, 0) DESC, f.id ASC`;
  return { text: sql, values };
};

const mapFarmerRow = (row, defaultPricePerLiter = 0) => {
  const totalVolume = Number(row.totalVolume || 0);
  const fallbackPrice = Number(defaultPricePerLiter || 0);
  const historicalGross = Number(row.pricedVolumeAmount || 0);
  const unpricedCount = fallbackPrice > 0 ? 0 : Number(row.unpricedValidCount ?? row.incompletePriceCount ?? 0);
  const hasFallback = fallbackPrice > 0;
  const milkValueComplete = unpricedCount === 0 || hasFallback;
  const storedGross = row.grossAmount === null || row.grossAmount === undefined ? null : Number(row.grossAmount);
  let grossAmount = null;
  if (unpricedCount === 0) {
    grossAmount = storedGross !== null ? storedGross : historicalGross;
  } else if (hasFallback) {
    grossAmount = storedGross !== null ? storedGross : (historicalGross > 0 ? historicalGross : Number((totalVolume * fallbackPrice).toFixed(2)));
  }
  const transportIsComplete = Number(row.transportIncompleteCount || 0) === 0;
  const totalTransport = transportIsComplete ? Number(row.totalTransport || 0) : null;
  const ejohezaEligibleLiters = Math.min(Math.max(totalVolume, 0), Math.max(0, Number(row.ejohezaEligibleVolume || 0)));
  const ejohezaReviewLiters = Math.max(0, totalVolume - ejohezaEligibleLiters);
  const ejohezaAmount = Number((ejohezaEligibleLiters * EJOHEZA_RATE_RWF_PER_LITER).toFixed(2));
  const historicalEjohezaReviewAmount = Number((ejohezaReviewLiters * EJOHEZA_RATE_RWF_PER_LITER).toFixed(2));
  const manualDeductions = Number(row.totalDeductions || 0);
  const totalDeductions = Number((manualDeductions + ejohezaAmount).toFixed(2));
  const netAmount = (transportIsComplete && milkValueComplete && grossAmount !== null && totalTransport !== null)
    ? Number((grossAmount - totalTransport - totalDeductions).toFixed(2))
    : null;
  return {
    farmerId: Number(row.farmerId),
    farmerName: row.farmerName,
    name: row.farmerName,
    village: row.village,
    phone: row.phone,
    nationalId: row.nationalId,
    idNumber: row.nationalId,
    accountNumber: row.accountNumber,
    collectionCenter: row.collectionCenter || row.village || null,
    collectorUserId: row.collectorUserId === null || row.collectorUserId === undefined ? null : Number(row.collectorUserId),
    totalMorning: Number(row.totalMorning || 0),
    totalEvening: Number(row.totalEvening || 0),
    totalVolume,
    originalVolume: Number(row.originalVolume ?? totalVolume),
    lostVolume: Number(row.lostVolume || 0),
    pricePerLiter: totalVolume > 0
      ? (grossAmount !== null ? Number((Number(grossAmount) / totalVolume).toFixed(2)) : (hasFallback ? fallbackPrice : null))
      : fallbackPrice,
    grossAmount,
    milkValueComplete,
    incompletePriceCount: unpricedCount,
    unpricedValidCount: unpricedCount,
    totalTransport,
    transportIsComplete,
    totalDeductions,
    manualDeductions,
    otherDeductions: Number(row.totalOther || 0),
    ejohezaDeductions: historicalEjohezaReviewAmount > 0 && ejohezaAmount === 0 ? null : ejohezaAmount,
    ejohezaEligibleLiters,
    ejohezaReviewLiters,
    historicalEjohezaReviewAmount,
    ejohezaCalculationStatus: historicalEjohezaReviewAmount > 0 ? 'HISTORICAL_REVIEW_REQUIRED' : 'CALCULATED',
    advanceDeductions: Number(row.totalAdvance || 0),
    umwendaDeductions: Number(row.totalUmwenda || 0),
    igipandeDeductions: Number(row.totalIgipande || 0),
    ifishiTotalDeductions: Number(totalDeductions.toFixed(2)),
    ifishiNetAmount: netAmount,
    netAmount,
  };
};

const applyEjohezaSnapshots = (farmer, snapshots = []) => {
  const farmerSnapshots = snapshots.filter((snapshot) => snapshot.farmerId === farmer.farmerId);
  const snapshotLiters = Number(farmerSnapshots.reduce((sum, snapshot) => sum + snapshot.liters, 0).toFixed(2));
  const snapshotAmount = Number(farmerSnapshots.reduce((sum, snapshot) => sum + snapshot.amount, 0).toFixed(2));
  const appliedAmount = Number((Number(farmer.ejohezaDeductions || 0) + snapshotAmount).toFixed(2));
  const reviewLiters = Math.max(0, Number((farmer.ejohezaReviewLiters - snapshotLiters).toFixed(2)));
  const historicalEjohezaReviewAmount = Number((reviewLiters * EJOHEZA_RATE_RWF_PER_LITER).toFixed(2));
  const totalDeductions = Number((farmer.totalDeductions + snapshotAmount).toFixed(2));
  const netAmount = farmer.netAmount === null ? null : Number((farmer.netAmount - snapshotAmount).toFixed(2));
  return {
    ...farmer,
    totalDeductions,
    ifishiTotalDeductions: Number(totalDeductions.toFixed(2)),
    ifishiNetAmount: netAmount,
    netAmount,
    ejohezaDeductions: historicalEjohezaReviewAmount > 0 && appliedAmount === 0 ? null : appliedAmount,
    ejohezaEligibleLiters: Number((farmer.ejohezaEligibleLiters + snapshotLiters).toFixed(2)),
    ejohezaReviewLiters: reviewLiters,
    historicalEjohezaReviewAmount,
    ejohezaCalculationStatus: historicalEjohezaReviewAmount > 0 ? 'HISTORICAL_REVIEW_REQUIRED' : 'CALCULATED',
  };
};

const getFarmerTotals = async (filters) => {
  const { exclusions, farmerSnapshots } = normalizeAccountingHistory(filters.ejohezaAccountingHistory, filters);
  const { text, values } = buildFarmerTotalsQuery({ ...filters, ejohezaExclusions: exclusions });
  const { rows } = await (filters.runQuery || query)(text, values);
  return rows.map((row) => applyEjohezaSnapshots(
    mapFarmerRow(row, filters.defaultPricePerLiter),
    farmerSnapshots
  ));
};

const buildMilkLossRecordsQuery = ({ ownerUserId, rangeStart, rangeEnd, centerFilter = null, farmerId = null, collectorUserId = null, assignedCollectorOnly = false }) => {
  const values = [ownerUserId, rangeStart, rangeEnd];
  const conditions = [
    'mr.owner_user_id = $1',
    'f.owner_user_id = $1',
    'mr.date BETWEEN $2 AND $3',
    "(COALESCE(mr.lost_volume_liters, 0) > 0 OR COALESCE(mr.status, 'valid') = 'cancelled')",
  ];
  if (farmerId) {
    values.push(farmerId);
    conditions.push(`f.id = $${values.length}`);
  }
  if (centerFilter) {
    values.push(centerFilter);
    conditions.push(`LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location))) = LOWER(BTRIM($${values.length}))`);
  }
  if (collectorUserId) {
    values.push(Number(collectorUserId));
    conditions.push(`f.collector_user_id = $${values.length}`);
  }
  if (assignedCollectorOnly) conditions.push(activeAssignmentCondition('f'));
  return {
    text: `SELECT mr.id, mr.farmer_id AS "farmerId", f.name AS "farmerName", mr.owner_user_id AS "ownerUserId",
        mr.date, mr.status, mr.volume_liters AS "originalVolume", mr.valid_volume_liters AS "validVolume",
        mr.lost_volume_liters AS "lostVolume", mr.adjustment_reason AS reason,
        mr.adjusted_by AS "adjustedBy", mr.adjusted_at AS "adjustedAt"
      FROM milk_records mr JOIN farmers f ON f.id = mr.farmer_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY mr.date DESC, mr.id DESC`,
    values,
  };
};

const getMilkLossRecords = async (filters) => {
  const { text, values } = buildMilkLossRecordsQuery(filters);
  const { rows } = await query(text, values);
  return rows.map((row) => ({
    ...row,
    date: String(row.date).slice(0, 10),
    originalVolume: Number(row.originalVolume ?? 0),
    validVolume: Number(row.status === 'cancelled' ? 0 : row.validVolume ?? row.originalVolume ?? 0),
    lostVolume: Number(row.status === 'cancelled' ? row.originalVolume ?? 0 : row.lostVolume ?? 0),
  }));
};

const getTotalFarmers = async ({ ownerUserId, centerFilter, collectorUserId = null, assignedCollectorOnly = false, runQuery = query }) => {
  const values = [ownerUserId];
  const conditions = ['f.owner_user_id = $1'];
  if (centerFilter) {
    values.push(centerFilter);
    conditions.push(`LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location))) = LOWER(BTRIM($${values.length}))`);
  }
  if (collectorUserId) {
    values.push(Number(collectorUserId));
    conditions.push(`f.collector_user_id = $${values.length}`);
  }
  if (assignedCollectorOnly) conditions.push(activeAssignmentCondition('f'));
  const { rows } = await runQuery(`SELECT COUNT(*)::integer AS total FROM farmers f WHERE ${conditions.join(' AND ')}`, values);
  return Number(rows[0]?.total || 0);
};

const buildMilkFilter = ({ ownerUserId, rangeStart, rangeEnd, centerFilter, farmerId, collectorUserId, assignedCollectorOnly = false }) => {
  const values = [ownerUserId, rangeStart, rangeEnd];
  const conditions = [
    'mr.owner_user_id = $1',
    'f.owner_user_id = $1',
    'mr.date BETWEEN $2 AND $3',
    "COALESCE(mr.status, 'valid') <> 'cancelled'",
  ];
  if (farmerId) {
    values.push(farmerId);
    conditions.push(`mr.farmer_id = $${values.length}`);
  }
  if (centerFilter) {
    values.push(centerFilter);
    conditions.push(`LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location))) = LOWER(BTRIM($${values.length}))`);
  }
  if (collectorUserId) {
    values.push(Number(collectorUserId));
    conditions.push(`f.collector_user_id = $${values.length}`);
  }
  if (assignedCollectorOnly) conditions.push(activeAssignmentCondition('f'));
  return { values, conditions };
};

const getPeriodTotals = async (filters) => {
  const { values, conditions } = buildMilkFilter(filters);
  const { rows } = await query(
    `SELECT COALESCE(SUM(COALESCE(mr.valid_volume_morning, mr.volume_morning)), 0) AS "totalMorning",
       COALESCE(SUM(COALESCE(mr.valid_volume_evening, mr.volume_evening)), 0) AS "totalEvening",
       COALESCE(SUM(COALESCE(mr.valid_volume_liters, mr.volume_liters)), 0) AS "totalVolume",
       COALESCE(SUM(COALESCE(mr.valid_amount, mr.amount)), 0) AS "totalAmount"
     FROM milk_records mr JOIN farmers f ON f.id = mr.farmer_id WHERE ${conditions.join(' AND ')}`,
    values
  );
  return rows[0] || {};
};

const getTodayTotals = async ({ ownerUserId, date, centerFilter, collectorUserId = null, assignedCollectorOnly = false }) => {
  const values = [ownerUserId, date];
  const conditions = ['mr.owner_user_id = $1', 'mr.date = $2', 'f.owner_user_id = $1', "COALESCE(mr.status, 'valid') <> 'cancelled'"];
  if (centerFilter) {
    values.push(centerFilter);
    conditions.push(`LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location))) = LOWER(BTRIM($${values.length}))`);
  }
  if (collectorUserId) {
    values.push(Number(collectorUserId));
    conditions.push(`f.collector_user_id = $${values.length}`);
  }
  if (assignedCollectorOnly) conditions.push(activeAssignmentCondition('f'));
  const { rows } = await query(
    `SELECT COALESCE(SUM(COALESCE(mr.valid_volume_morning, mr.volume_morning)), 0) AS "todayMorning",
       COALESCE(SUM(COALESCE(mr.valid_volume_evening, mr.volume_evening)), 0) AS "todayEvening",
       COALESCE(SUM(COALESCE(mr.valid_volume_liters, mr.volume_liters)), 0) AS "todayTotal",
       COALESCE(SUM(COALESCE(mr.valid_amount, mr.amount)), 0) AS "todayAmount"
     FROM milk_records mr JOIN farmers f ON f.id = mr.farmer_id WHERE ${conditions.join(' AND ')}`,
    values
  );
  return rows[0] || {};
};

const buildTotalDeductionsQuery = ({ ownerUserId, rangeStart, rangeEnd, centerFilter = null, farmerId = null, collectorUserId = null }) => {
  const values = [ownerUserId, rangeStart, rangeEnd];
  const conditions = ['d.owner_user_id = $1', 'f.owner_user_id = $1', "d.status = 'Active'", 'd.date BETWEEN $2 AND $3', "LOWER(BTRIM(d.type)) IN ('other', 'advance', 'umwenda', 'igipande')"];
  if (farmerId) {
    values.push(farmerId);
    conditions.push(`d.farmer_id = $${values.length}`);
  }
  if (centerFilter) {
    values.push(centerFilter);
    conditions.push(`LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location))) = LOWER(BTRIM($${values.length}))`);
  }
  if (collectorUserId) {
    values.push(Number(collectorUserId));
    conditions.push(`f.collector_user_id = $${values.length}`);
  }
  return {
    text: `SELECT COALESCE(SUM(d.amount), 0) AS total FROM deductions d
      JOIN farmers f ON f.id = d.farmer_id WHERE ${conditions.join(' AND ')}`,
    values,
  };
};

const getTotalDeductions = async (filters) => {
  const { text, values } = buildTotalDeductionsQuery(filters);
  const { rows } = await query(text, values);
  return Number(rows[0]?.total || 0);
};

const getCurrentCenterPrice = async ({ ownerUserId, centerName, date }) => {
  const centerCondition = centerName ? 'AND LOWER(BTRIM(c.name)) = LOWER(BTRIM($2))' : '';
  const values = [ownerUserId];
  if (centerName) values.push(centerName);
  values.push(date || new Date().toISOString().slice(0, 10));
  const dateParamIndex = values.length;
  const { rows } = await query(
    `SELECT c.id, c.name,
       COALESCE(price.price_per_liter, c.price_per_liter, 400) AS "pricePerLiter"
     FROM collection_centers c
     LEFT JOIN LATERAL (
       SELECT p.price_per_liter FROM collection_center_prices p
       WHERE p.collection_center_id = c.id AND p.owner_user_id = c.owner_user_id AND p.effective_date <= $${dateParamIndex}
       ORDER BY p.effective_date DESC, p.id DESC LIMIT 1
     ) price ON TRUE
     WHERE c.owner_user_id = $1 ${centerCondition}
     ORDER BY c.id ASC LIMIT 1`,
    values
  );
  if (rows[0]) return rows[0];
  return { pricePerLiter: 400 };
};

const buildCollectorEntriesQuery = ({ ownerUserId, startDate, endDate }) => ({
  text: `SELECT cm.id, cm.owner_user_id, cm.date AS collection_date,
       cm.volume_liters, cm.price_per_liter, cm.status, cm.valid_volume_liters,
       cm.adjusted_by AS voided_by, cm.adjusted_at AS voided_at,
       cm.adjustment_reason AS void_reason,
       COALESCE(NULLIF(cm.price_per_liter, 0), price.price_per_liter, 0) AS applicable_price_per_liter,
       COALESCE(losses.farmer_lost_liters, 0) AS farmer_lost_liters
     FROM milk_records cm
     LEFT JOIN LATERAL (
       SELECT p.price_per_liter FROM collector_milk_prices p
       WHERE p.owner_user_id = cm.owner_user_id AND p.effective_date <= cm.date
       ORDER BY p.effective_date DESC, p.id DESC LIMIT 1
     ) price ON TRUE
     LEFT JOIN LATERAL (
       SELECT SUM(mr.lost_volume_liters) AS farmer_lost_liters
       FROM milk_records mr WHERE mr.owner_user_id = cm.owner_user_id AND mr.date = cm.date
         AND mr.farmer_id IS NOT NULL AND mr.is_owner_milk = FALSE
     ) losses ON TRUE
     WHERE cm.owner_user_id = $1 AND cm.is_owner_milk = TRUE AND cm.date BETWEEN $2 AND $3
     ORDER BY cm.date ASC`,
  values: [ownerUserId, startDate, endDate],
});

const getCollectorEntries = async (filters) => {
  const { text, values } = buildCollectorEntriesQuery(filters);
  const { rows } = await query(text, values);
  return rows.map((row) => ({
    ...mapCollectorRow(row),
    pricePerLiter: Number(row.applicable_price_per_liter || 0),
    priceResolved: true,
  }));
};

const getCollectorPriceAtDate = async ({ ownerUserId, date }) => {
  const { rows } = await query(
    `SELECT price_per_liter AS "pricePerLiter" FROM collector_milk_prices
     WHERE owner_user_id = $1 AND effective_date <= $2 ORDER BY effective_date DESC, id DESC LIMIT 1`,
    [ownerUserId, date]
  );
  return rows[0] || null;
};

const getFarmerValidLitersByDate = async ({ ownerUserId, collectorUserId = null, centerFilter = null, rangeStart, rangeEnd, runQuery = query }) => {
  const values = [rangeStart, rangeEnd, ownerUserId];
  const filters = [];
  if (centerFilter) {
    values.push(centerFilter);
    filters.push(`AND LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location))) = LOWER(BTRIM($${values.length}))`);
  }
  if (collectorUserId) {
    values.push(Number(collectorUserId));
    filters.push(`AND f.collector_user_id = $${values.length}`);
  }
  const { rows } = await runQuery(
    `SELECT mr.date, COALESCE(SUM(COALESCE(mr.valid_volume_liters, mr.volume_liters)), 0) AS valid_liters
     FROM milk_records mr JOIN farmers f ON f.id = mr.farmer_id AND f.owner_user_id = $3
     WHERE mr.date BETWEEN $1 AND $2 AND mr.owner_user_id = $3
       AND COALESCE(mr.status, 'valid') <> 'cancelled' ${filters.join(' ')}
     GROUP BY mr.date`,
    values
  );
  return new Map(rows.map((row) => [formatDateKey(row.date), Number(row.valid_liters || 0)]));
};

const getFarmerValidTotalsByDate = async ({ ownerUserId, collectorUserId = null, centerFilter = null, rangeStart, rangeEnd, runQuery = query }) => {
  const values = [Number(ownerUserId), rangeStart, rangeEnd];
  const filters = [];
  if (centerFilter) {
    values.push(centerFilter);
    filters.push(`AND LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location))) = LOWER(BTRIM($${values.length}))`);
  }
  if (collectorUserId) {
    values.push(Number(collectorUserId));
    filters.push(`AND f.collector_user_id = $${values.length}`);
  }
  const { rows } = await runQuery(
    `SELECT mr.date,
       SUM(CASE WHEN mr.status = 'cancelled' THEN 0 ELSE COALESCE(mr.valid_volume_liters, mr.volume_liters, 0) END) AS valid_liters,
       SUM(COALESCE(mr.original_volume_liters, mr.volume_liters, 0)) AS original_liters,
       SUM(CASE WHEN mr.status = 'cancelled' THEN COALESCE(mr.original_volume_liters, mr.volume_liters, 0) ELSE COALESCE(mr.lost_volume_liters, 0) END) AS lost_liters,
       SUM(CASE WHEN mr.status = 'cancelled' THEN 0 ELSE COALESCE(NULLIF(mr.valid_amount, 0), CASE
         WHEN mr.amount > 0 AND COALESCE(mr.valid_volume_liters, mr.volume_liters, 0) = COALESCE(mr.original_volume_liters, mr.volume_liters, 0) THEN mr.amount
         ELSE COALESCE(mr.valid_volume_liters, mr.volume_liters, 0) * COALESCE(NULLIF(mr.price_per_liter, 0), ccp.price_per_liter, NULLIF(cc.price_per_liter, 0), 400) END) END) AS gross_amount,
       COUNT(*) FILTER (WHERE mr.status <> 'cancelled' AND COALESCE(mr.valid_volume_liters, mr.volume_liters, 0) > 0
         AND COALESCE(NULLIF(mr.valid_amount, 0), CASE
           WHEN mr.amount > 0 AND COALESCE(mr.valid_volume_liters, mr.volume_liters, 0) = COALESCE(mr.original_volume_liters, mr.volume_liters, 0) THEN mr.amount
           ELSE COALESCE(mr.valid_volume_liters, mr.volume_liters, 0) * COALESCE(NULLIF(mr.price_per_liter, 0), ccp.price_per_liter, NULLIF(cc.price_per_liter, 0), 400) END) IS NULL) AS unpriced_valid_count
     FROM milk_records mr
     JOIN farmers f ON f.id = mr.farmer_id AND f.owner_user_id = $1
     LEFT JOIN collection_centers cc ON cc.owner_user_id = f.owner_user_id
       AND LOWER(BTRIM(cc.name)) = LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location)))
     LEFT JOIN LATERAL (
       SELECT prices.price_per_liter FROM collection_center_prices prices
       WHERE prices.collection_center_id = cc.id AND prices.owner_user_id = f.owner_user_id
         AND prices.effective_date <= mr.date
       ORDER BY prices.effective_date DESC, prices.id DESC LIMIT 1
     ) ccp ON TRUE
     WHERE mr.owner_user_id = $1 AND mr.date BETWEEN $2 AND $3
      AND mr.is_owner_milk = FALSE ${filters.join(' ')}
     GROUP BY mr.date ORDER BY mr.date ASC`,
    values
  );
  return new Map(rows.map((row) => [formatDateKey(row.date), {
    validLiters: Number(row.valid_liters || 0),
    originalLiters: Number(row.original_liters || 0),
    lostLiters: Number(row.lost_liters || 0),
    grossAmount: Number(row.unpriced_valid_count || 0) > 0 ? null : Number(row.gross_amount || 0),
    milkValueComplete: Number(row.unpriced_valid_count || 0) === 0,
  }]));
};

const buildDairyCollectorTotalsQuery = ({ ownerUserId, rangeStart, rangeEnd, centerFilter = null }) => {
  const values = [Number(ownerUserId), rangeStart, rangeEnd];
  const validVolume = 'COALESCE(mr.valid_volume_liters, mr.volume_liters, 0)';
  const historicalPrice = 'COALESCE(NULLIF(mr.price_per_liter, 0), ccp.price_per_liter, NULLIF(cc.price_per_liter, 0), 400)';
  const historicalAmount = `COALESCE(NULLIF(mr.valid_amount, 0), CASE
    WHEN mr.amount > 0 AND ${validVolume} = COALESCE(mr.original_volume_liters, mr.volume_liters, 0) THEN mr.amount
    ELSE ${validVolume} * ${historicalPrice} END)`;
  const validAmount = `CASE WHEN mr.id IS NULL OR COALESCE(mr.status, 'valid') = 'cancelled' THEN 0
    ELSE ${historicalAmount} END`;
  let centerCondition = '';
  if (centerFilter) {
    values.push(centerFilter);
    centerCondition = `AND LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location))) = LOWER(BTRIM($${values.length}))`;
  }
  return {
    text: `WITH assignment_scope AS (
       SELECT DISTINCT ca.dairy_user_id, ca.collector_user_id
       FROM collector_assignments ca
       WHERE ca.dairy_user_id = $1
         AND (ca.created_at AT TIME ZONE 'Africa/Kigali')::date <= $3::date
         AND (ca.revoked_at IS NULL OR (ca.revoked_at AT TIME ZONE 'Africa/Kigali')::date >= $2::date)
     ),
     eligible_farmers AS (
       SELECT f.id AS farmer_id,
         f.collector_user_id,
         COALESCE(SUM(CASE WHEN mr.id IS NULL OR COALESCE(mr.status, 'valid') = 'cancelled' THEN 0
           ELSE ${validVolume} END), 0) AS valid_volume,
         COALESCE(SUM(${validAmount}), 0) AS gross_amount,
         COUNT(*) FILTER (WHERE mr.id IS NOT NULL AND COALESCE(mr.status, 'valid') <> 'cancelled'
           AND ${validVolume} > 0 AND ${historicalAmount} IS NULL)::integer AS unpriced_count
       FROM farmers f
       JOIN assignment_scope ca ON f.owner_user_id = ca.dairy_user_id
         AND f.collector_user_id = ca.collector_user_id
       LEFT JOIN collection_centers cc ON cc.owner_user_id = f.owner_user_id
         AND LOWER(BTRIM(cc.name)) = LOWER(BTRIM(COALESCE(NULLIF(f.collection_center, ''), f.location)))
       LEFT JOIN milk_records mr ON mr.farmer_id = f.id AND mr.owner_user_id = f.owner_user_id
         AND mr.date BETWEEN $2 AND $3 AND mr.is_owner_milk = FALSE
       LEFT JOIN LATERAL (
         SELECT prices.price_per_liter FROM collection_center_prices prices
         WHERE prices.collection_center_id = cc.id AND prices.owner_user_id = f.owner_user_id
           AND prices.effective_date <= mr.date
         ORDER BY prices.effective_date DESC, prices.id DESC LIMIT 1
       ) ccp ON TRUE
       WHERE f.owner_user_id = $1 ${centerCondition}
       GROUP BY f.id, f.collector_user_id
       HAVING COALESCE(SUM(CASE WHEN mr.id IS NULL OR COALESCE(mr.status, 'valid') = 'cancelled' THEN 0
         ELSE ${validVolume} END), 0) > 0
     )
     SELECT u.id AS "collectorUserId",
       u.id AS collector_user_id,
       COALESCE(u.name, 'Umucunda') AS name,
       COALESCE(u.name, 'Umucunda') AS collector_name,
       COALESCE(u.phone, '—') AS phone,
       '—' AS "nationalId",
       '—' AS national_id,
       'Kuri Konti / Cash' AS "accountNumber",
       'Kuri Konti / Cash' AS account_number,
       COUNT(ef.farmer_id)::integer AS "assignedFarmerCount",
       COALESCE(SUM(ef.valid_volume), 0) AS "totalVolume",
       COALESCE(SUM(ef.valid_volume), 0) AS total_volume,
       COALESCE(SUM(ef.gross_amount), 0) AS "grossAmount",
       COALESCE(SUM(ef.gross_amount), 0) AS gross_amount,
       COALESCE(SUM(ef.unpriced_count), 0)::integer AS "unpricedMilkCount"
     FROM assignment_scope ca
     JOIN eligible_farmers ef ON ef.collector_user_id = ca.collector_user_id
     JOIN users u ON u.id = ca.collector_user_id AND u.account_type = 'COLLECTOR'
     GROUP BY u.id, u.name, u.phone ORDER BY u.name ASC, u.id ASC`,
    values,
  };
};

const getDairyCollectorTotals = async ({ runQuery = query, ...filters }) => {
  const { text, values } = buildDairyCollectorTotalsQuery(filters);
  const { rows } = await runQuery(text, values);
  return rows.map((row) => ({
    ...row,
    collectorUserId: Number(row.collectorUserId ?? row.collector_user_id),
    collectorName: row.collectorName ?? row.name ?? 'Umucunda',
    name: row.name ?? row.collectorName ?? 'Umucunda',
    assignedFarmerCount: Number(row.assignedFarmerCount || 0),
    totalVolume: Number(row.totalVolume ?? row.total_volume ?? 0),
    validVolumeLiters: Number(row.validVolumeLiters ?? row.totalVolume ?? row.total_volume ?? 0),
    grossAmount: Number(row.unpricedMilkCount || 0) > 0 ? null : (row.grossAmount !== null && row.gross_amount !== null ? Number(row.grossAmount ?? row.gross_amount ?? 0) : null),
    milkValueComplete: Number(row.unpricedMilkCount || 0) === 0,
    phone: row.phone || '—',
    nationalId: row.nationalId || row.national_id || '—',
    accountNumber: row.accountNumber || row.account_number || 'Kuri Konti / Cash',
  }));
};

const getUserProfile = async (id) => {
  const { rows } = await query(
    `SELECT id, name, email, role, account_type AS "accountType", phone
     FROM users WHERE id = $1 LIMIT 1`,
    [id]
  );
  if (!rows[0]) return null;
  return {
    ...rows[0],
    nationalId: '—',
    accountNumber: 'Kuri Konti / Cash',
  };
};

const getCollectorDairyOwnerId = async (collectorUserId, runQuery = query) => {
  const { rows } = await runQuery(
    'SELECT dairy_user_id FROM collector_assignments WHERE collector_user_id = $1 AND revoked_at IS NULL ORDER BY dairy_user_id ASC LIMIT 1',
    [Number(collectorUserId)]
  );
  return rows[0] ? Number(rows[0].dairy_user_id) : null;
};

const getDairyCollectorLinks = async (dairyUserId) => {
  const { rows } = await query(
    `SELECT f.id AS "farmerId", f.name AS "farmerName", f.account_number AS "accountNumber",
       f.collector_user_id AS "collectorUserId"
     FROM farmers f JOIN collector_assignments ca
       ON ca.dairy_user_id = f.owner_user_id AND ca.collector_user_id = f.collector_user_id
    WHERE f.owner_user_id = $1 AND f.collector_user_id IS NOT NULL AND ca.revoked_at IS NULL ORDER BY f.id ASC`,
    [dairyUserId]
  );
  return rows;
};

const getAllowedCollectorIds = async (dairyUserId) => {
  const { rows } = await query(
    `SELECT DISTINCT ca.collector_user_id AS id FROM collector_assignments ca
     JOIN farmers f ON f.owner_user_id = ca.dairy_user_id AND f.collector_user_id = ca.collector_user_id
    WHERE ca.dairy_user_id = $1 AND ca.revoked_at IS NULL ORDER BY ca.collector_user_id`,
    [dairyUserId]
  );
  return rows.map((row) => Number(row.id));
};

const getCollectorProfiles = async (ids) => {
  if (!ids.length) return new Map();
  const { rows } = await query(
    `SELECT id, name, phone, account_type AS "accountType"
     FROM users WHERE id = ANY($1::bigint[]) AND account_type = 'COLLECTOR'`,
    [ids]
  );
  return new Map(rows.map((row) => [Number(row.id), {
    ...row,
    nationalId: '—',
    accountNumber: 'Kuri Konti / Cash',
  }]));
};

module.exports = {
  buildFarmerTotalsQuery,
  buildTotalDeductionsQuery,
  buildMilkLossRecordsQuery,
  mapFarmerRow,
  getFarmerTotals,
  normalizeAccountingHistory,
  applyEjohezaSnapshots,
  getTotalFarmers,
  getPeriodTotals,
  getTodayTotals,
  getTotalDeductions,
  getMilkLossRecords,
  getCurrentCenterPrice,
  getCollectorEntries,
  buildCollectorEntriesQuery,
  getCollectorPriceAtDate,
  getFarmerValidLitersByDate,
  getFarmerValidTotalsByDate,
  buildDairyCollectorTotalsQuery,
  getDairyCollectorTotals,
  getUserProfile,
  getCollectorDairyOwnerId,
  getDairyCollectorLinks,
  getAllowedCollectorIds,
  getCollectorProfiles,
};
