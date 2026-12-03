import { NextResponse } from 'next/server';

const { getAuthenticatedUser } = require('@/lib/security/authenticate.js');
const { query } = require('@/lib/postgres.js');
const reportRepository = require('@/lib/repositories/reportRepository.js');
const { getFarmerTotals, getCollectorDairyOwnerId } = reportRepository;
const settlementRepository = require('@/lib/repositories/farmerSettlementRepository.js');
const ReportService = require('@/lib/services/monthly-report-service.js');
const { createSettlementRecord, confirmSettlement, hasValidSaccoAccount } = require('@/lib/services/farmer-settlement-service.js');
const { requireCollector, assertAssignedCollector, parsePositiveId, parsePositiveAmount, parsePeriod } = require('@/lib/services/farmer-settlement-access.js');
const { getCurrentAccountingPeriod, getAccountingDate, getHalfMonthDateRange } = require('@/lib/utils/accounting-period.js');
const { getUkweziPeriodKind } = require('@/lib/utils/deduction-period.js');
const Notifications = require('@/lib/services/notification-service.js');
const Subscriptions = require('@/lib/services/subscription-service.js');

export const runtime = 'nodejs';

const statusFor = (error) => error.statusCode || (error.code === 'DATABASE_NOT_CONFIGURED' || error.code === 'SESSION_SECRET_NOT_CONFIGURED' ? 503 : 500);
const settlementErrorResponse = (error) => {
  if (error.code === '42P01' || error.code === '42703') {
    return NextResponse.json({ ok: false, code: 'SETTLEMENT_SCHEMA_UNAVAILABLE', message: 'Settlement information is temporarily unavailable.' }, { status: 503 });
  }
  const status = statusFor(error);
  if (status >= 500) {
    return NextResponse.json({ ok: false, code: 'SETTLEMENTS_UNAVAILABLE', message: 'Settlement information is temporarily unavailable.' }, { status });
  }
  return NextResponse.json({ ok: false, message: error.message || 'Unable to process the settlement request.' }, { status });
};

const getAssignedFarmer = async (collectorUserId, farmerId) => {
  const { rows } = await query(
    `SELECT f.id AS "farmerId", f.owner_user_id AS "ownerUserId", f.account_number AS "accountNumber", f.name AS "farmerName"
     FROM farmers f
     JOIN collector_assignments ca ON ca.dairy_user_id = f.owner_user_id
       AND ca.collector_user_id = f.collector_user_id AND ca.revoked_at IS NULL
     WHERE f.id = $1 AND f.collector_user_id = $2 LIMIT 1`,
    [farmerId, collectorUserId]
  );
  return rows[0] || null;
};

const notifySettlementActivity = async ({ type, ownerUserId, farmerId, farmerName, amount, reference, periodStart, periodEnd }) => {
  try {
    await Notifications.createBusinessActivityNotification({
      type,
      ownerUserId: Number(ownerUserId),
      farmerId: Number(farmerId),
      farmerName,
      amount,
      date: periodEnd,
      reference,
    });
  } catch (error) {
    const code = error?.code ? String(error.code).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) : 'NOTIFICATION_WRITE_FAILED';
    console.error('[settlements] Business activity notification failed.', { code, ownerUserId: Number(ownerUserId) || null, type });
  }
  await Subscriptions.deliverOwnerSubscriptionEmails({ ownerUserId });
};

export async function GET(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ ok: false, message: 'Not authenticated.' }, { status: 401 });
    requireCollector(user);
    const { searchParams } = new URL(request.url);
    const action = String(searchParams.get('action') || 'summary').toLowerCase();

    if (action === 'confirmations') {
      const currentPeriod = getCurrentAccountingPeriod();
      const { periodStart, periodEnd } = parsePeriod(searchParams.get('periodStart') || currentPeriod.startDate, searchParams.get('periodEnd') || currentPeriod.endDate);
      const { rows } = await query(
        `SELECT s.id AS "settlementId", s.farmer_id AS "farmerId", f.name AS "farmerName",
           s.owner_user_id AS "ownerUserId", s.amount, s.payment_method AS "paymentMethod",
           s.payment_reference AS "paymentReference", s.period_start AS "periodStart", s.period_end AS "periodEnd",
           s.status, s.approved_at AS "approvedAt", s.confirmed_at AS "confirmedAt",
           s.confirmed_by AS "confirmedBy", s.reason
         FROM farmer_settlement_records s
         JOIN farmers f ON f.id = s.farmer_id AND f.owner_user_id = s.owner_user_id
         JOIN collector_assignments ca ON ca.dairy_user_id = s.owner_user_id
           AND ca.collector_user_id = $1 AND ca.revoked_at IS NULL
         WHERE f.collector_user_id = $1 AND s.period_start = $2::date AND s.period_end = $3::date
         ORDER BY s.created_at DESC, s.id DESC`,
        [user.id, periodStart, periodEnd]
      );
      return NextResponse.json({ ok: true, periodStart, periodEnd, data: rows });
    }

    if (action === 'debts') {
      const { rows } = await query(
        `SELECT d.*, f.name AS farmer_name FROM farmer_debt_ledgers d
         JOIN farmers f ON f.id = d.farmer_id AND f.owner_user_id = d.owner_user_id
         JOIN collector_assignments ca ON ca.dairy_user_id = f.owner_user_id
           AND ca.collector_user_id = f.collector_user_id AND ca.revoked_at IS NULL
         WHERE f.collector_user_id = $1 AND d.status IN ('OPEN', 'PARTIALLY_SETTLED')
         ORDER BY d.period_end DESC, d.id DESC`,
        [user.id]
      );
      return NextResponse.json({ ok: true, data: rows });
    }
    return NextResponse.json({ ok: false, message: 'Unsupported settlement query.' }, { status: 400 });
  } catch (error) {
    return settlementErrorResponse(error);
  }
}

export async function POST(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ ok: false, message: 'Not authenticated.' }, { status: 401 });
    requireCollector(user);
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ ok: false, message: 'A JSON object is required.' }, { status: 400 });
    const action = String(body.action || '').toLowerCase();

    if (action === 'close-period') {
      const { periodStart, periodEnd } = parsePeriod(body.periodStart, body.periodEnd);
      const periodKind = periodStart.slice(-2) === '01' ? 'first-half'
        : periodStart.slice(-2) === '16' ? 'second-half'
          : null;
      const expectedRange = periodKind
        ? getHalfMonthDateRange(Number(periodStart.slice(0, 4)), Number(periodStart.slice(5, 7)), periodKind)
        : null;
      if (getUkweziPeriodKind(periodStart, periodEnd) === null
        || !expectedRange || expectedRange.startDate !== periodStart || expectedRange.endDate !== periodEnd) {
        throw Object.assign(new Error('Choose a valid Ukwezi half-month period.'), { statusCode: 400 });
      }
      if (periodEnd >= getAccountingDate()) {
        throw Object.assign(new Error('Only a completed Ukwezi period can be closed.'), { statusCode: 400 });
      }
      const ownerUserId = await getCollectorDairyOwnerId(Number(user.id)) || Number(user.id);
      const ejohezaAccountingHistory = await settlementRepository.getPeriodAccountingHistory({
        ownerUserId,
        collectorUserId: Number(user.id),
        rangeStart: periodStart,
        rangeEnd: periodEnd,
      });
      const farmers = await getFarmerTotals({
        ownerUserId,
        collectorUserId: Number(user.id),
        assignedCollectorOnly: true,
        rangeStart: periodStart,
        rangeEnd: periodEnd,
        ejohezaAccountingHistory,
      });
      if (farmers.some((farmer) => farmer.ejohezaCalculationStatus === 'HISTORICAL_REVIEW_REQUIRED')) {
        throw Object.assign(new Error('Historical Ejoheza requires owner review before this period can be closed.'), { statusCode: 409, code: 'EJOHEZA_HISTORICAL_REVIEW_REQUIRED' });
      }
      if (farmers.some((farmer) => farmer.netAmount === null || farmer.netAmount === undefined || !Number.isFinite(Number(farmer.netAmount)))) {
        throw Object.assign(new Error('The period contains incomplete farmer earnings; resolve the missing values before closing it.'), { statusCode: 409 });
      }
      const collectorAccounting = await ReportService.calculateCollectorBalanceSheet({
        collectorUserId: Number(user.id),
        farmerOwnerUserId: ownerUserId,
        farmerCollectorUserId: Number(user.id),
        rangeStart: periodStart,
        rangeEnd: periodEnd,
        farmerTotals: farmers,
        ejohezaAccountingHistory,
        repository: reportRepository,
      });
      if (collectorAccounting.ejohezaCalculationStatus === 'HISTORICAL_REVIEW_REQUIRED') {
        throw Object.assign(new Error('Historical Collector Ejoheza requires owner review before this period can be closed.'), { statusCode: 409, code: 'EJOHEZA_HISTORICAL_REVIEW_REQUIRED' });
      }
      const result = await settlementRepository.closeUkweziPeriod({
        ownerUserId,
        collectorUserId: Number(user.id),
        actorId: Number(user.id),
        periodStart,
        periodEnd,
        farmers,
        collectorEjoheza: {
          liters: collectorAccounting.collectorEjohezaLiters,
          amount: collectorAccounting.collectorEjohezaAmount,
          ejohezaCalculationStatus: collectorAccounting.ejohezaCalculationStatus,
        },
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (action === 'confirm') {
      const settlementId = parsePositiveId(body.settlementId, 'settlementId');
      const farmerId = parsePositiveId(body.farmerId, 'farmerId');
      const { periodStart, periodEnd } = parsePeriod(body.periodStart, body.periodEnd);
      const { rows } = await query(
        `SELECT s.owner_user_id AS "ownerUserId", f.id AS "farmerId", f.name AS "farmerName", ca.collector_user_id AS "assignedCollectorUserId"
         FROM farmer_settlement_records s JOIN farmers f ON f.id = s.farmer_id AND f.owner_user_id = s.owner_user_id
         JOIN collector_assignments ca ON ca.dairy_user_id = s.owner_user_id
           AND ca.collector_user_id = $1 AND ca.revoked_at IS NULL
         WHERE f.collector_user_id = $1 AND s.id = $2 AND s.farmer_id = $3 AND s.period_start = $4::date AND s.period_end = $5::date
           AND s.status = 'APPROVED' LIMIT 1`,
        [user.id, settlementId, farmerId, periodStart, periodEnd]
      );
      if (!rows[0]) return NextResponse.json({ ok: false, message: 'Settlement not found for your assignment and period.' }, { status: 404 });
      assertAssignedCollector(user, rows[0].assignedCollectorUserId);
      const record = await confirmSettlement({
        repo: settlementRepository, settlementId, collectorUserId: Number(user.id), farmerId,
        ownerUserId: Number(rows[0].ownerUserId), periodStart, periodEnd,
      });
      await notifySettlementActivity({
        type: 'settlement_confirmed',
        ownerUserId: Number(rows[0].ownerUserId),
        farmerId,
        farmerName: rows[0].farmerName,
        amount: record.amount,
        reference: `settlement:${settlementId}:confirmed`,
        periodStart,
        periodEnd,
      });
      return NextResponse.json({ ok: true, record });
    }

    if (action === 'cash') {
      const farmerId = parsePositiveId(body.farmerId, 'farmerId');
      const amount = parsePositiveAmount(body.amount);
      const { periodStart, periodEnd } = parsePeriod(body.periodStart, body.periodEnd);
      const idempotencyKey = String(body.requestKey || '').trim();
      if (!idempotencyKey || idempotencyKey.length > 120) throw Object.assign(new Error('A requestKey of 1 to 120 characters is required.'), { statusCode: 400 });
      const farmer = await getAssignedFarmer(Number(user.id), farmerId);
      if (!farmer) return NextResponse.json({ ok: false, message: 'Farmer not found for your active assignment.' }, { status: 404 });
      if (hasValidSaccoAccount(farmer)) return NextResponse.json({ ok: false, message: 'Cash approval is only available for retained farmers without a valid payment account.' }, { status: 409 });
      const ownerUserId = Number(farmer.ownerUserId);
      const paymentReference = `cash-${ownerUserId}-${idempotencyKey}`;
      const existingRecord = await settlementRepository.getSettlementByReference({
        farmerId,
        ownerUserId,
        paymentType: 'CASH',
        paymentReference,
      });
      if (existingRecord) {
        if (Number(existingRecord.amount) !== amount || existingRecord.periodStart !== periodStart || existingRecord.periodEnd !== periodEnd) {
          throw Object.assign(new Error('The request key was already used for a different cash settlement.'), { statusCode: 409 });
        }
        return NextResponse.json({ ok: true, record: existingRecord, duplicate: true });
      }
      const ejohezaAccountingHistory = await settlementRepository.getPeriodAccountingHistory({
        ownerUserId,
        collectorUserId: Number(user.id),
        rangeStart: periodStart,
        rangeEnd: periodEnd,
      });
      const payableRows = await getFarmerTotals({
        ownerUserId,
        farmerId,
        collectorUserId: user.id,
        assignedCollectorOnly: true,
        rangeStart: periodStart,
        rangeEnd: periodEnd,
        ejohezaAccountingHistory,
      });
      if (payableRows[0]?.ejohezaCalculationStatus === 'HISTORICAL_REVIEW_REQUIRED') {
        throw Object.assign(new Error('Historical Ejoheza requires owner review before this farmer can be paid.'), { statusCode: 409, code: 'EJOHEZA_HISTORICAL_REVIEW_REQUIRED' });
      }
      const payable = Number(payableRows[0]?.netAmount);
      if (!Number.isFinite(payable) || payable <= 0 || amount > payable) throw Object.assign(new Error('Cash amount exceeds the farmer’s verified payable balance.'), { statusCode: 400 });
      const { rows: existingPayments } = await query(
        `SELECT COALESCE(SUM(amount), 0) AS amount FROM farmer_settlement_records
         WHERE owner_user_id = $1 AND farmer_id = $2 AND payment_type = 'CASH'
           AND period_start = $3::date AND period_end = $4::date
           AND status IN ('APPROVED', 'CONFIRMED')`,
        [ownerUserId, farmerId, periodStart, periodEnd]
      );
      if (amount + Number(existingPayments[0]?.amount || 0) > payable) {
        throw Object.assign(new Error('Cash amount exceeds the farmer’s remaining payable balance.'), { statusCode: 400 });
      }
      const record = await createSettlementRecord({
        repo: settlementRepository, farmerId, ownerUserId, collectorUserId: Number(user.id), amount, paymentMethod: 'CASH', paymentType: 'CASH',
        periodStart, periodEnd, reason: 'NO_SACCO_ACCOUNT', notes: body.notes || null,
        approvedBy: Number(user.id), paymentReference, maxPayable: payable,
      });
      await notifySettlementActivity({
        type: 'cash_payout_approved',
        ownerUserId,
        farmerId,
        farmerName: farmer.farmerName,
        amount,
        reference: `cash-payout:${paymentReference}`,
        periodStart,
        periodEnd,
      });
      return NextResponse.json({ ok: true, record });
    }

    if (action === 'debt') {
      const farmerId = parsePositiveId(body.farmerId, 'farmerId');
      const openingBalance = parsePositiveAmount(body.openingBalance, 'openingBalance');
      const { periodStart, periodEnd } = parsePeriod(body.periodStart, body.periodEnd);
      const requestKey = String(body.requestKey || '').trim();
      if (!requestKey || requestKey.length > 120) throw Object.assign(new Error('A requestKey of 1 to 120 characters is required.'), { statusCode: 400 });
      const farmer = await getAssignedFarmer(Number(user.id), farmerId);
      if (!farmer) return NextResponse.json({ ok: false, message: 'Farmer not found for your active assignment.' }, { status: 404 });
      const ownerUserId = Number(farmer.ownerUserId);
      const ledger = await settlementRepository.createDebtLedgerEntry({
        farmerId, ownerUserId, collectorUserId: Number(user.id), openingBalance, remainingBalance: openingBalance, periodStart, periodEnd,
        reason: body.reason || 'DEBT', notes: body.notes || null, createdBy: Number(user.id), requestKey,
      });
      await notifySettlementActivity({
        type: 'debt_created',
        ownerUserId,
        farmerId,
        farmerName: farmer.farmerName,
        amount: openingBalance,
        reference: `debt:${ownerUserId}:${requestKey}`,
        periodStart,
        periodEnd,
      });
      return NextResponse.json({ ok: true, ledger });
    }

    if (action === 'debt-repayment') {
      const debtId = parsePositiveId(body.debtId, 'debtId');
      const amount = parsePositiveAmount(body.amount);
      const requestKey = String(body.requestKey || '').trim();
      if (!requestKey || requestKey.length > 120) throw Object.assign(new Error('A requestKey of 1 to 120 characters is required.'), { statusCode: 400 });
      const { rows: debts } = await query(
        `SELECT d.owner_user_id AS "ownerUserId", d.farmer_id AS "farmerId", f.name AS "farmerName" FROM farmer_debt_ledgers d
         JOIN farmers f ON f.id = d.farmer_id AND f.owner_user_id = d.owner_user_id
         JOIN collector_assignments ca ON ca.dairy_user_id = f.owner_user_id
           AND ca.collector_user_id = f.collector_user_id AND ca.revoked_at IS NULL
         WHERE d.id = $1 AND f.collector_user_id = $2 LIMIT 1`,
        [debtId, user.id]
      );
      if (!debts[0]) return NextResponse.json({ ok: false, message: 'Debt not found for your active assignment.' }, { status: 404 });
      const result = await settlementRepository.repayDebt({
        debtId, ownerUserId: Number(debts[0].ownerUserId), collectorUserId: Number(user.id), amount, actorId: Number(user.id), requestKey,
        reason: body.reason || 'PARTIAL_RECOVERY',
      });
      if (!result.duplicate) {
        await notifySettlementActivity({
          type: 'debt_repaid',
          ownerUserId: Number(debts[0].ownerUserId),
          farmerId: Number(debts[0].farmerId),
          farmerName: debts[0].farmerName,
          amount: result.repayment.amount,
          reference: `debt-repayment:${requestKey}`,
        });
      }
      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ ok: false, message: 'Unsupported settlement action.' }, { status: 400 });
  } catch (error) {
    const status = error instanceof SyntaxError ? 400 : statusFor(error);
    return status >= 500 ? settlementErrorResponse(error) : NextResponse.json({ ok: false, message: error.message || 'Unable to process settlement action.' }, { status });
  }
}
