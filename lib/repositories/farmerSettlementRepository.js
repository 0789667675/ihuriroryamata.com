const { createHash } = require('node:crypto');
const { query, getPool } = require('../postgres.js');
const { queueBusinessEventEmail } = require('./subscriptionRepository.js');
const { planPeriodDebtRecovery } = require('../services/farmer-settlement-service.js');

const handlesSettlementAudit = true;

const requireDatabaseForWrite = (operationName = 'Settlement write') => {
  if (!process.env.DATABASE_URL) {
    const error = new Error(`Supabase PostgreSQL DATABASE_URL is not configured for ${operationName}.`);
    error.code = 'DATABASE_NOT_CONFIGURED';
    throw error;
  }
};

const roundAmount = (value) => Number(Number(value || 0).toFixed(2));

const normalizeRecord = (record) => ({
  ...record,
  amount: roundAmount(record.amount),
  settledAmount: roundAmount(record.settledAmount || 0),
  remainingAmount: roundAmount(record.remainingAmount || record.amount || 0),
  paidAmount: roundAmount(record.paidAmount || 0),
  status: String(record.status || 'PENDING'),
  approvalStatus: String(record.approvalStatus || 'PENDING'),
  paymentType: String(record.paymentType || record.payment_type || 'SACCO'),
  paymentMethod: String(record.paymentMethod || record.payment_method || 'SACCO'),
  periodType: String(record.periodType || record.period_type || 'monthly'),
  periodStart: record.periodStart || record.period_start || null,
  periodEnd: record.periodEnd || record.period_end || null,
  approvedBy: record.approvedBy ?? record.approved_by ?? null,
  approvedAt: record.approvedAt || record.approved_at || null,
  actualPaymentDate: record.actualPaymentDate || record.actual_payment_at || null,
  confirmedBy: record.confirmedBy ?? record.confirmed_by ?? null,
  confirmedAt: record.confirmedAt || record.confirmed_at || null,
  createdAt: record.createdAt || record.created_at || null,
  updatedAt: record.updatedAt || record.updated_at || null,
});

const createAuditLog = async ({ ownerUserId, actorId, entityType, entityId, action, details }) => {
  requireDatabaseForWrite('audit logging');
  const { rows } = await query(
    `INSERT INTO audit_logs (entity_type, entity_id, action, details, changed_by, owner_user_id)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6) RETURNING *`,
    [entityType, entityId, action, JSON.stringify(details || {}), actorId || null, ownerUserId || null]
  );
  return rows[0];
};

const createSettlementRecord = async (record) => {
  requireDatabaseForWrite('settlement record creation');
  const payload = normalizeRecord({
    ...record,
    status: record.status || 'PENDING',
    approvalStatus: record.approvalStatus || 'PENDING',
    amount: roundAmount(record.amount),
  });

  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const farmer = payload.collectorUserId
      ? await client.query(
        `SELECT f.id FROM farmers f
         JOIN collector_assignments ca ON ca.dairy_user_id = f.owner_user_id
           AND ca.collector_user_id = f.collector_user_id AND ca.revoked_at IS NULL
         WHERE f.id = $1 AND f.owner_user_id = $2 AND f.collector_user_id = $3
         FOR KEY SHARE OF f, ca`,
        [payload.farmerId, payload.ownerUserId, Number(payload.collectorUserId)]
      )
      : await client.query('SELECT id FROM farmers WHERE id = $1 AND owner_user_id = $2 FOR KEY SHARE', [payload.farmerId, payload.ownerUserId]);
    if (!farmer.rows[0]) throw Object.assign(new Error('Farmer does not belong to this owner.'), { statusCode: 404 });
    if (payload.maxPayable !== undefined && payload.maxPayable !== null) {
      await client.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [`cash:${payload.ownerUserId}:${payload.farmerId}:${payload.periodStart}:${payload.periodEnd}`]
      );
      if (payload.paymentReference) {
        const duplicate = await client.query(
          `SELECT * FROM farmer_settlement_records
           WHERE owner_user_id = $1 AND farmer_id = $2 AND payment_type = $3 AND payment_reference = $4
           FOR UPDATE`,
          [payload.ownerUserId, payload.farmerId, payload.paymentType, payload.paymentReference]
        );
        if (duplicate.rows[0]) {
          const existing = normalizeRecord(duplicate.rows[0]);
          if (existing.amount !== payload.amount || existing.periodStart !== payload.periodStart || existing.periodEnd !== payload.periodEnd) {
            throw Object.assign(new Error('The request key was already used for a different cash settlement.'), { statusCode: 409 });
          }
          await client.query('COMMIT');
          return existing;
        }
      }
      const { rows: existingPayments } = await client.query(
        `SELECT COALESCE(SUM(amount), 0) AS amount FROM farmer_settlement_records
         WHERE owner_user_id = $1 AND farmer_id = $2 AND payment_type = 'CASH'
           AND period_start = $3::date AND period_end = $4::date
           AND status IN ('APPROVED', 'CONFIRMED')`,
        [payload.ownerUserId, payload.farmerId, payload.periodStart, payload.periodEnd]
      );
      if (payload.amount + Number(existingPayments[0]?.amount || 0) > Number(payload.maxPayable)) {
        throw Object.assign(new Error('Cash amount exceeds the farmer’s remaining payable balance.'), { statusCode: 400 });
      }
    }
    const { rows } = await client.query(
      `INSERT INTO farmer_settlement_records (
        farmer_id, owner_user_id, payment_method, payment_type, amount, settled_amount,
        remaining_amount, status, approval_status, approved_by, approved_at,
        actual_payment_at, period_type, period_start, period_end, reason, notes,
        payment_reference, audit_context
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
        $16, $17, $18, $19::jsonb
      ) ON CONFLICT (owner_user_id, farmer_id, payment_type, payment_reference)
        WHERE payment_reference IS NOT NULL DO NOTHING RETURNING *`,
      [
        payload.farmerId,
        payload.ownerUserId,
        payload.paymentMethod,
        payload.paymentType,
        payload.amount,
        roundAmount(payload.settledAmount || 0),
        roundAmount(payload.remainingAmount || payload.amount),
        payload.status,
        payload.approvalStatus,
        payload.approvedBy,
        payload.approvedAt,
        payload.actualPaymentDate,
        payload.periodType,
        payload.periodStart,
        payload.periodEnd,
        payload.reason,
        payload.notes,
        payload.paymentReference,
        JSON.stringify(payload.auditContext || {}),
      ]
    );
    let saved = rows[0];
    if (!saved && payload.paymentReference) {
      const existing = await client.query(
        `SELECT * FROM farmer_settlement_records
         WHERE owner_user_id = $1 AND farmer_id = $2 AND payment_type = $3 AND payment_reference = $4 LIMIT 1`,
        [payload.ownerUserId, payload.farmerId, payload.paymentType, payload.paymentReference]
      );
      saved = existing.rows[0];
    }
    if (!saved) throw new Error('Settlement record was not persisted.');
    if (rows[0]) await client.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, details, changed_by, owner_user_id)
       VALUES ('farmer_settlement_record', $1, 'cash_payment_approved', $2::jsonb, $3, $4)`,
      [saved.id, JSON.stringify({ farmerId: payload.farmerId, amount: payload.amount, paymentMethod: payload.paymentMethod, periodStart: payload.periodStart, periodEnd: payload.periodEnd }), payload.approvedBy, payload.ownerUserId]
    );
    if (rows[0] && payload.paymentType === 'CASH' && payload.status === 'APPROVED') {
      await queueBusinessEventEmail({
        client,
        ownerUserId: payload.ownerUserId,
        eventType: 'cash_payout_approved',
        reference: saved.id,
        farmerId: payload.farmerId,
        amount: payload.amount,
        periodStart: payload.periodStart,
        periodEnd: payload.periodEnd,
      });
    }
    await client.query('COMMIT');
    return normalizeRecord(saved);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const getSettlementRecord = async ({ settlementId, farmerId = null, ownerUserId = null }) => {
  requireDatabaseForWrite('settlement lookup');
  const values = [settlementId];
  const clauses = ['id = $1'];
  if (farmerId) {
    values.push(farmerId);
    clauses.push(`farmer_id = $${values.length}`);
  }
  if (ownerUserId) {
    values.push(ownerUserId);
    clauses.push(`owner_user_id = $${values.length}`);
  }
  const { rows } = await query(
    `SELECT * FROM farmer_settlement_records WHERE ${clauses.join(' AND ')} LIMIT 1`,
    values
  );
  return rows[0] ? normalizeRecord(rows[0]) : null;
};

const getSettlementByReference = async ({ farmerId, ownerUserId, paymentType = 'CASH', paymentReference }) => {
  requireDatabaseForWrite('settlement lookup');
  const { rows } = await query(
    `SELECT * FROM farmer_settlement_records
     WHERE owner_user_id = $1 AND farmer_id = $2 AND payment_type = $3 AND payment_reference = $4
     LIMIT 1`,
    [ownerUserId, farmerId, paymentType, paymentReference]
  );
  return rows[0] ? normalizeRecord(rows[0]) : null;
};

const confirmSettlementRecord = async ({ settlementId, collectorUserId, confirmedAt, periodStart, periodEnd, farmerId, ownerUserId }) => {
  requireDatabaseForWrite('settlement confirmation');
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE farmer_settlement_records
      SET status = 'CONFIRMED', confirmed_by = $1, confirmed_at = $2, actual_payment_at = $2, settled_amount = amount,
           remaining_amount = 0, updated_at = NOW()
       WHERE id = $3 AND period_start = $4::date AND period_end = $5::date
         AND farmer_id = $6 AND owner_user_id = $7 AND status = 'APPROVED'
         AND EXISTS (
           SELECT 1 FROM farmers f
           JOIN collector_assignments ca ON ca.dairy_user_id = f.owner_user_id
             AND ca.collector_user_id = $1 AND ca.revoked_at IS NULL
           WHERE f.id = farmer_settlement_records.farmer_id
             AND f.owner_user_id = farmer_settlement_records.owner_user_id
             AND f.collector_user_id = $1
         ) RETURNING *`,
      [collectorUserId, confirmedAt, settlementId, periodStart, periodEnd, farmerId, ownerUserId]
    );
    if (rows[0]) await client.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, details, changed_by, owner_user_id)
       VALUES ('farmer_settlement_record', $1, 'collector_confirmed_payment', $2::jsonb, $3, $4)`,
      [rows[0].id, JSON.stringify({ farmerId: rows[0].farmer_id, collectorUserId, periodStart, periodEnd, confirmedAt }), collectorUserId, rows[0].owner_user_id]
    );
    if (rows[0]) {
      await queueBusinessEventEmail({
        client,
        ownerUserId: rows[0].owner_user_id,
        eventType: 'settlement_confirmed',
        reference: rows[0].id,
        farmerId: rows[0].farmer_id,
        amount: rows[0].amount,
        periodStart,
        periodEnd,
      });
    }
    await client.query('COMMIT');
    return rows[0] ? normalizeRecord(rows[0]) : null;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const createDebtLedgerEntry = async (entry) => {
  requireDatabaseForWrite('debt ledger creation');
  const payload = {
    ...entry,
    openingBalance: roundAmount(entry.openingBalance),
    remainingBalance: roundAmount(entry.remainingBalance ?? entry.openingBalance),
    totalRepaid: roundAmount(entry.totalRepaid || 0),
    status: String(entry.status || 'OPEN'),
    periodStart: entry.periodStart || entry.period_start || null,
    periodEnd: entry.periodEnd || entry.period_end || null,
    reason: entry.reason || 'DEBT',
    source: entry.source || 'DEBT',
    requestKey: entry.requestKey || null,
    createdAt: entry.createdAt || new Date().toISOString(),
    updatedAt: entry.updatedAt || new Date().toISOString(),
  };

  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    if (payload.requestKey) {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`debt:${payload.ownerUserId}:${payload.requestKey}`]);
      const duplicate = await client.query('SELECT * FROM farmer_debt_ledgers WHERE owner_user_id = $1 AND request_key = $2 LIMIT 1', [payload.ownerUserId, payload.requestKey]);
      if (duplicate.rows[0]) {
        await client.query('COMMIT');
        return duplicate.rows[0];
      }
    }
    const farmer = payload.collectorUserId
      ? await client.query(
        `SELECT f.id FROM farmers f
         JOIN collector_assignments ca ON ca.dairy_user_id = f.owner_user_id
           AND ca.collector_user_id = f.collector_user_id AND ca.revoked_at IS NULL
         WHERE f.id = $1 AND f.owner_user_id = $2 AND f.collector_user_id = $3
         FOR KEY SHARE OF f, ca`,
        [payload.farmerId, payload.ownerUserId, Number(payload.collectorUserId)]
      )
      : await client.query('SELECT id FROM farmers WHERE id = $1 AND owner_user_id = $2 FOR KEY SHARE', [payload.farmerId, payload.ownerUserId]);
    if (!farmer.rows[0]) throw Object.assign(new Error('Farmer does not belong to this owner.'), { statusCode: 404 });
    const { rows } = await client.query(
      `INSERT INTO farmer_debt_ledgers (
        farmer_id, owner_user_id, opening_balance, remaining_balance, total_repaid,
        status, period_start, period_end, reason, source, notes, created_by, audit_context, request_key
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14) RETURNING *`,
      [
        payload.farmerId,
        payload.ownerUserId,
        payload.openingBalance,
        payload.remainingBalance,
        payload.totalRepaid,
        payload.status,
        payload.periodStart,
        payload.periodEnd,
        payload.reason,
        payload.source,
        payload.notes || null,
        payload.createdBy || null,
        JSON.stringify(payload.auditContext || {}),
        payload.requestKey,
      ]
    );
    if (!rows[0]) throw new Error('Debt ledger was not persisted.');
    await client.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, details, changed_by, owner_user_id)
       VALUES ('farmer_debt_ledger', $1, 'created', $2::jsonb, $3, $4)`,
      [rows[0].id, JSON.stringify({ farmerId: payload.farmerId, openingBalance: payload.openingBalance, periodStart: payload.periodStart, periodEnd: payload.periodEnd }), payload.createdBy, payload.ownerUserId]
    );
    await queueBusinessEventEmail({
      client,
      ownerUserId: payload.ownerUserId,
      eventType: 'debt_created',
      reference: payload.requestKey || rows[0].id,
      farmerId: payload.farmerId,
      amount: payload.openingBalance,
      periodStart: payload.periodStart,
      periodEnd: payload.periodEnd,
    });
    await client.query('COMMIT');
    return rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const repayDebt = async ({ debtId, ownerUserId, amount, actorId, requestKey, reason, collectorUserId = null }) => {
  requireDatabaseForWrite('debt repayment');
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`repayment:${ownerUserId}:${requestKey}`]);
    const prior = await client.query(
      'SELECT * FROM farmer_debt_repayments WHERE owner_user_id = $1 AND request_key = $2 LIMIT 1',
      [ownerUserId, requestKey]
    );
    if (prior.rows[0]) {
      await client.query('COMMIT');
      return { repayment: prior.rows[0], duplicate: true };
    }
    const locked = collectorUserId
      ? await client.query(
        `SELECT d.*,
           COALESCE((
             SELECT SUM(r.amount) FROM farmer_debt_repayments r
             WHERE r.debt_ledger_id = d.id AND r.owner_user_id = d.owner_user_id
           ), 0) AS tracked_repayments
         FROM farmer_debt_ledgers d
         JOIN farmers f ON f.id = d.farmer_id AND f.owner_user_id = d.owner_user_id
         JOIN collector_assignments ca ON ca.dairy_user_id = f.owner_user_id
           AND ca.collector_user_id = f.collector_user_id AND ca.revoked_at IS NULL
         WHERE d.id = $1 AND d.owner_user_id = $2 AND f.collector_user_id = $3
         FOR UPDATE OF d, ca`,
        [debtId, ownerUserId, Number(collectorUserId)]
      )
      : await client.query(
        `SELECT * FROM farmer_debt_ledgers WHERE id = $1 AND owner_user_id = $2 FOR UPDATE`,
        [debtId, ownerUserId]
      );
    const debt = locked.rows[0];
    if (!debt) throw Object.assign(new Error('Debt ledger not found for this owner.'), { statusCode: 404 });
    const appliedAmount = roundAmount(Math.min(Number(amount), Number(debt.remaining_balance)));
    if (appliedAmount <= 0) throw Object.assign(new Error('Debt has no outstanding balance.'), { statusCode: 409 });
    const balanceAfter = roundAmount(Number(debt.remaining_balance) - appliedAmount);
    const totalRepaid = roundAmount(Number(debt.total_repaid) + appliedAmount);
    const status = balanceAfter > 0 ? 'PARTIALLY_SETTLED' : 'SETTLED';
    const updated = await client.query(
      `UPDATE farmer_debt_ledgers SET remaining_balance = $1, total_repaid = $2, status = $3, updated_at = NOW()
       WHERE id = $4 AND owner_user_id = $5 RETURNING *`,
      [balanceAfter, totalRepaid, status, debtId, ownerUserId]
    );
    const inserted = await client.query(
      `INSERT INTO farmer_debt_repayments (debt_ledger_id, owner_user_id, actor_id, request_key, amount, balance_after, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [debtId, ownerUserId, actorId, requestKey, appliedAmount, balanceAfter, reason || 'PARTIAL_RECOVERY']
    );
    await client.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, details, changed_by, owner_user_id)
       VALUES ('farmer_debt_ledger', $1, 'repayment', $2::jsonb, $3, $4)`,
      [debtId, JSON.stringify({ repaymentId: inserted.rows[0].id, amount: appliedAmount, balanceAfter, requestKey, reason }), actorId, ownerUserId]
    );
    await queueBusinessEventEmail({
      client,
      ownerUserId,
      eventType: 'debt_repaid',
      reference: requestKey,
      farmerId: debt.farmer_id,
      amount: appliedAmount,
    });
    await client.query('COMMIT');
    return { repayment: inserted.rows[0], debt: updated.rows[0], duplicate: false };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const closeUkweziPeriod = async ({ ownerUserId, collectorUserId, actorId, periodStart, periodEnd, farmers, collectorEjoheza = null }) => {
  requireDatabaseForWrite('Ukwezi period close');
  if (!Array.isArray(farmers) || farmers.some((farmer) => !Number.isSafeInteger(Number(farmer.farmerId)) || !Number.isFinite(Number(farmer.netAmount)))) {
    throw Object.assign(new Error('The period close requires complete farmer earnings from the verified report.'), { statusCode: 400 });
  }
  const normalizedFarmers = [...farmers]
    .map((farmer) => ({ farmerId: Number(farmer.farmerId), netAmount: roundAmount(farmer.netAmount) }))
    .sort((left, right) => left.farmerId - right.farmerId);
  if (new Set(normalizedFarmers.map((farmer) => farmer.farmerId)).size !== normalizedFarmers.length) {
    throw Object.assign(new Error('A farmer may appear only once in the period close.'), { statusCode: 400 });
  }
  let snapshotHash;
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const closeLock = `ukwezi-close:${ownerUserId}:${collectorUserId}:${periodStart}:${periodEnd}`;
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [closeLock]);
    const priorClose = await client.query(
      `SELECT * FROM farmer_settlement_period_closures
       WHERE owner_user_id = $1 AND collector_user_id = $2
         AND period_start = $3::date AND period_end = $4::date
       FOR UPDATE`,
      [ownerUserId, collectorUserId, periodStart, periodEnd]
    );
    for (const farmer of normalizedFarmers) {
      const assigned = await client.query(
        `SELECT f.id FROM farmers f
         JOIN collector_assignments ca ON ca.dairy_user_id = f.owner_user_id
           AND ca.collector_user_id = f.collector_user_id AND ca.revoked_at IS NULL
         WHERE f.id = $1 AND f.owner_user_id = $2 AND f.collector_user_id = $3
         FOR KEY SHARE OF f, ca`,
        [farmer.farmerId, ownerUserId, collectorUserId]
      );
      if (!assigned.rows[0]) throw Object.assign(new Error('A farmer is no longer within this collector assignment.'), { statusCode: 409 });
    }

    const debts = await client.query(
      `SELECT d.*,
         COALESCE((
           SELECT SUM(r.amount) FROM farmer_debt_repayments r
           WHERE r.debt_ledger_id = d.id AND r.owner_user_id = d.owner_user_id
         ), 0) AS tracked_repayments
       FROM farmer_debt_ledgers d
       JOIN farmers f ON f.id = d.farmer_id AND f.owner_user_id = d.owner_user_id
       JOIN collector_assignments ca ON ca.dairy_user_id = f.owner_user_id
         AND ca.collector_user_id = f.collector_user_id AND ca.revoked_at IS NULL
       WHERE d.owner_user_id = $1 AND f.collector_user_id = $2
         AND d.status IN ('OPEN', 'PARTIALLY_SETTLED', 'SETTLED')
         AND d.source IN ('DEDUCTION', 'DEBT')
         AND d.opening_balance > 0
         AND d.period_end < $3::date
       ORDER BY d.period_end, d.id
       FOR UPDATE OF d, ca`,
      [ownerUserId, collectorUserId, periodStart]
    );
    const inconsistentDebt = debts.rows.find((debt) => debt.status !== 'SETTLED' && Number(debt.remaining_balance) > 0 && (
      Math.abs(Number(debt.total_repaid) - Number(debt.tracked_repayments)) > 0.005
      || Math.abs(Number(debt.remaining_balance) - (Number(debt.opening_balance) - Number(debt.tracked_repayments))) > 0.005
    ));
    if (inconsistentDebt) {
      throw Object.assign(new Error('An eligible farmer debt ledger has incomplete repayment history. Review that ledger before closing this period.'), { statusCode: 409, code: 'DEBT_HISTORY_INCOMPLETE' });
    }
    const debtByFarmer = new Map();
    for (const debt of debts.rows.filter((row) => row.status !== 'SETTLED' && Number(row.remaining_balance) > 0)) {
      const farmerDebts = debtByFarmer.get(Number(debt.farmer_id)) || [];
      farmerDebts.push(debt);
      debtByFarmer.set(Number(debt.farmer_id), farmerDebts);
    }
    const confirmedPayments = await client.query(
      `SELECT farmer_id, COALESCE(SUM(
         CASE WHEN status = 'CONFIRMED' THEN settled_amount ELSE amount END
       ), 0) AS amount
       FROM farmer_settlement_records
       WHERE owner_user_id = $1 AND period_start = $2::date AND period_end = $3::date
         AND status IN ('APPROVED', 'CONFIRMED')
       GROUP BY farmer_id`,
      [ownerUserId, periodStart, periodEnd]
    );
    const confirmedByFarmer = new Map(confirmedPayments.rows.map((row) => [Number(row.farmer_id), Number(row.amount)]));
    const priorRepayments = await client.query(
      `SELECT d.farmer_id, COALESCE(SUM(r.amount), 0) AS amount
       FROM farmer_debt_repayments r
       JOIN farmer_debt_ledgers d ON d.id = r.debt_ledger_id AND d.owner_user_id = r.owner_user_id
       WHERE r.owner_user_id = $1
         AND ((r.period_start = $2::date AND r.period_end = $3::date)
           OR (r.period_start IS NULL AND (r.created_at AT TIME ZONE 'Africa/Kigali')::date BETWEEN $2::date AND $3::date))
         AND COALESCE(r.reason, '') <> 'UKWEZI_PERIOD_CLOSE'
       GROUP BY d.farmer_id`,
      [ownerUserId, periodStart, periodEnd]
    );
    const repaidByFarmer = new Map(priorRepayments.rows.map((row) => [Number(row.farmer_id), Number(row.amount)]));
    snapshotHash = createHash('sha256').update(JSON.stringify({
      farmers: normalizedFarmers,
      confirmedPayments: [...confirmedByFarmer].sort(([left], [right]) => left - right),
      otherPeriodRepayments: [...repaidByFarmer].sort(([left], [right]) => left - right),
      debtLedgers: debts.rows.map((debt) => [
        Number(debt.id),
        Number(debt.farmer_id),
        Number(debt.opening_balance),
        String(debt.source),
        String(debt.period_start),
        String(debt.period_end),
      ]),
    })).digest('hex');
    if (priorClose.rows[0]) {
      if (priorClose.rows[0].snapshot_hash !== snapshotHash) {
        throw Object.assign(new Error('This Ukwezi period was already closed with different earnings or payments. Preserve the original audit history and record an authorized manual adjustment.'), { statusCode: 409, code: 'PERIOD_CLOSE_CORRECTION_REQUIRED' });
      }
      await client.query('COMMIT');
      return { closure: priorClose.rows[0], duplicate: true, totalRecovered: roundAmount(priorClose.rows[0].total_recovered) };
    }
    let totalRecovered = 0;
    for (const farmer of normalizedFarmers) {
      const availableEarnings = Math.max(0, roundAmount(
        farmer.netAmount - Number(confirmedByFarmer.get(farmer.farmerId) || 0) - Number(repaidByFarmer.get(farmer.farmerId) || 0)
      ));
      const recovery = planPeriodDebtRecovery({
        debts: debtByFarmer.get(farmer.farmerId) || [],
        availableEarnings,
      });
      for (const allocation of recovery.allocations) {
        const debt = (debtByFarmer.get(farmer.farmerId) || []).find((row) => Number(row.id) === Number(allocation.debtId));
        if (!debt) throw new Error('Locked debt ledger disappeared during period close.');
        const requestKey = `ukwezi:${periodStart}:${periodEnd}:${farmer.farmerId}:${allocation.debtId}`;
        const updated = await client.query(
          `UPDATE farmer_debt_ledgers SET remaining_balance = $1, total_repaid = total_repaid + $2,
             status = $3, updated_at = NOW()
           WHERE id = $4 AND owner_user_id = $5 AND remaining_balance = $6
           RETURNING *`,
          [allocation.remainingDebt, allocation.recoveredAmount, allocation.remainingDebt > 0 ? 'PARTIALLY_SETTLED' : 'SETTLED',
            allocation.debtId, ownerUserId, debt.remaining_balance]
        );
        if (!updated.rows[0]) throw Object.assign(new Error('Debt changed while the Ukwezi period was being closed.'), { statusCode: 409 });
        const repayment = await client.query(
          `INSERT INTO farmer_debt_repayments
            (debt_ledger_id, owner_user_id, actor_id, request_key, amount, balance_after, reason, period_start, period_end)
           VALUES ($1, $2, $3, $4, $5, $6, 'UKWEZI_PERIOD_CLOSE', $7::date, $8::date)
           RETURNING id`,
          [allocation.debtId, ownerUserId, actorId, requestKey, allocation.recoveredAmount, allocation.remainingDebt, periodStart, periodEnd]
        );
        await client.query(
          `INSERT INTO audit_logs (entity_type, entity_id, action, details, changed_by, owner_user_id)
           VALUES ('farmer_debt_ledger', $1, 'period_debt_recovery', $2::jsonb, $3, $4)`,
          [allocation.debtId, JSON.stringify({
            repaymentId: repayment.rows[0].id,
            farmerId: farmer.farmerId,
            amount: allocation.recoveredAmount,
            remainingBalance: allocation.remainingDebt,
            periodStart,
            periodEnd,
            requestKey,
          }), actorId, ownerUserId]
        );
        totalRecovered = roundAmount(totalRecovered + allocation.recoveredAmount);
      }
    }
    const closure = await client.query(
      `INSERT INTO farmer_settlement_period_closures
        (owner_user_id, collector_user_id, period_start, period_end, snapshot_hash, total_recovered, closed_by)
       VALUES ($1, $2, $3::date, $4::date, $5, $6, $7)
       RETURNING *`,
      [ownerUserId, collectorUserId, periodStart, periodEnd, snapshotHash, totalRecovered, actorId]
    );
    await client.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, details, changed_by, owner_user_id)
       VALUES ('farmer_settlement_period', $1, 'period_closed', $2::jsonb, $3, $4)`,
      [closure.rows[0].id, JSON.stringify({
        collectorUserId,
        periodStart,
        periodEnd,
        snapshotHash,
        totalRecovered,
        farmerCount: normalizedFarmers.length,
        farmerEjoheza: farmers
          .filter((farmer) => farmer.ejohezaCalculationStatus !== 'HISTORICAL_REVIEW_REQUIRED' && farmer.ejohezaDeductions != null)
          .map((farmer) => ({
            farmerId: Number(farmer.farmerId),
            liters: roundAmount(farmer.ejohezaEligibleLiters || 0),
            amount: roundAmount(farmer.ejohezaDeductions),
          })),
        collectorEjoheza: collectorEjoheza && collectorEjoheza.ejohezaCalculationStatus !== 'HISTORICAL_REVIEW_REQUIRED'
          ? {
            liters: roundAmount(collectorEjoheza.liters || 0),
            amount: roundAmount(collectorEjoheza.amount || 0),
          }
          : null,
      }), actorId, ownerUserId]
    );
    await client.query('COMMIT');
    return { closure: closure.rows[0], duplicate: false, totalRecovered };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const updateDebtLedger = async (debt) => {
  requireDatabaseForWrite('debt ledger update');
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE farmer_debt_ledgers
       SET remaining_balance = $1, total_repaid = $2, status = $3, updated_at = NOW(), audit_context = COALESCE(audit_context, '{}'::jsonb) || $4::jsonb
       WHERE id = $5 AND owner_user_id = $6 RETURNING *`,
      [roundAmount(debt.remainingBalance), roundAmount(debt.totalRepaid || 0), debt.status, JSON.stringify(debt.auditContext || {}), debt.id, debt.ownerUserId]
    );
    if (!rows[0]) throw Object.assign(new Error('Debt ledger not found for this owner.'), { statusCode: 404 });
    await client.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, details, changed_by, owner_user_id)
       VALUES ('farmer_debt_ledger', $1, 'repayment', $2::jsonb, $3, $4)`,
      [rows[0].id, JSON.stringify(debt.auditContext || {}), debt.auditContext?.actorId || null, debt.ownerUserId]
    );
    await client.query('COMMIT');
    return rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const getPeriodAccountingHistory = async ({ ownerUserId, rangeStart, rangeEnd, collectorUserId = null, runQuery = query }) => {
  const values = [ownerUserId, rangeStart, rangeEnd];
  const closureCollectorFilter = collectorUserId ? ' AND c.collector_user_id = $4' : '';
  const settlementCollectorFilter = collectorUserId ? ' AND f.collector_user_id = $4' : '';
  if (collectorUserId) values.push(Number(collectorUserId));
  const { rows } = await runQuery(
    `SELECT 'closure'::text AS history_type, c.period_start, c.period_end,
        c.collector_user_id, NULL::bigint AS farmer_id, a.details
     FROM farmer_settlement_period_closures c
     LEFT JOIN audit_logs a ON a.entity_type = 'farmer_settlement_period'
       AND a.entity_id = c.id AND a.action = 'period_closed' AND a.owner_user_id = c.owner_user_id
     WHERE c.owner_user_id = $1 AND c.period_start <= $3::date AND c.period_end >= $2::date${closureCollectorFilter}
     UNION ALL
     SELECT 'settlement'::text AS history_type, s.period_start, s.period_end,
        f.collector_user_id, s.farmer_id, '{}'::jsonb AS details
     FROM farmer_settlement_records s
     JOIN farmers f ON f.id = s.farmer_id AND f.owner_user_id = s.owner_user_id
     WHERE s.owner_user_id = $1 AND s.period_start IS NOT NULL AND s.period_end IS NOT NULL
       AND s.period_start <= $3::date AND s.period_end >= $2::date
       AND s.status IN ('APPROVED', 'CONFIRMED')${settlementCollectorFilter}
     ORDER BY period_start, period_end, history_type`,
    values
  );
  return rows;
};

const getPeriodFinancials = async ({ ownerUserId, rangeStart, rangeEnd, collectorUserId = null, runQuery = query }) => {
  if (!process.env.DATABASE_URL) {
    const error = new Error('Supabase PostgreSQL DATABASE_URL is not configured for settlement report reads.');
    error.code = 'DATABASE_NOT_CONFIGURED';
    throw error;
  }
  const values = [ownerUserId, rangeStart, rangeEnd];
  const farmerFilter = collectorUserId ? ' AND f.collector_user_id = $4' : '';
  if (collectorUserId) values.push(Number(collectorUserId));
  const settlements = await runQuery(
    `SELECT s.*, f.name AS farmer_name, f.account_number AS farmer_account_number
     FROM farmer_settlement_records s
     JOIN farmers f ON f.id = s.farmer_id AND f.owner_user_id = s.owner_user_id
     WHERE s.owner_user_id = $1 AND s.period_start = $2::date AND s.period_end = $3::date${farmerFilter}
     ORDER BY s.farmer_id, s.created_at, s.id`,
    values
  );
  const repayments = await runQuery(
    `SELECT r.*, f.name AS farmer_name
     FROM farmer_debt_repayments r
     JOIN farmer_debt_ledgers d ON d.id = r.debt_ledger_id AND d.owner_user_id = r.owner_user_id
     JOIN farmers f ON f.id = d.farmer_id AND f.owner_user_id = d.owner_user_id
     WHERE r.owner_user_id = $1
       AND ((
         r.period_start = $2::date AND r.period_end = $3::date
       ) OR (
         r.period_start IS NULL
         AND (r.created_at AT TIME ZONE 'Africa/Kigali')::date BETWEEN $2::date AND $3::date
       ))${farmerFilter}
     ORDER BY d.farmer_id, r.created_at, r.id`,
    values
  );
  const debtValues = [ownerUserId, rangeEnd, rangeStart];
  const debtFarmerFilter = collectorUserId ? ' AND f.collector_user_id = $4' : '';
  if (collectorUserId) debtValues.push(Number(collectorUserId));
  const debts = await runQuery(
    `SELECT d.id, d.farmer_id, d.opening_balance, d.remaining_balance, d.total_repaid, d.status,
       d.period_start, d.period_end, d.created_at,
      COALESCE(SUM(r.amount) FILTER (WHERE
        COALESCE(r.period_end, (r.created_at AT TIME ZONE 'Africa/Kigali')::date) <= $2::date
      ), 0) AS repaid_through_end,
      COALESCE(SUM(r.amount) FILTER (WHERE
        d.period_start < $3::date
        AND COALESCE(r.period_end, (r.created_at AT TIME ZONE 'Africa/Kigali')::date) < $3::date
      ), 0) AS repaid_before_start,
       COALESCE(SUM(r.amount), 0) AS tracked_repayments,
       GREATEST(d.total_repaid - COALESCE(SUM(r.amount), 0), 0) AS legacy_unallocated_repayments
     FROM farmer_debt_ledgers d
     JOIN farmers f ON f.id = d.farmer_id AND f.owner_user_id = d.owner_user_id
     LEFT JOIN farmer_debt_repayments r ON r.debt_ledger_id = d.id AND r.owner_user_id = d.owner_user_id
    WHERE d.owner_user_id = $1 AND (d.created_at AT TIME ZONE 'Africa/Kigali')::date <= $2::date${debtFarmerFilter}
     GROUP BY d.id, d.farmer_id
     ORDER BY d.farmer_id, d.id`,
      debtValues
  );
  return { settlements: settlements.rows, repayments: repayments.rows, debts: debts.rows };
};

module.exports = {
  handlesSettlementAudit,
  createAuditLog,
  createSettlementRecord,
  getSettlementRecord,
  getSettlementByReference,
  confirmSettlementRecord,
  createDebtLedgerEntry,
  repayDebt,
  closeUkweziPeriod,
  getPeriodAccountingHistory,
  updateDebtLedger,
  getPeriodFinancials,
  normalizeRecord,
};
