export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';

const { getAuthenticatedUser } = require('@/lib/security/authenticate.js');
const { requireAccountType } = require('@/lib/security/account-access.js');
const mccService = require('@/lib/services/mcc-service.js');

export const runtime = 'nodejs';

const respondError = (error, fallback) => {
  const status = error.statusCode || 500;
  return NextResponse.json({ message: error.message || fallback, error: error.message }, { status });
};

export async function GET(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTION_CENTER');

    const params = new URL(request.url).searchParams;
    const now = new Date();
    const year = Number(params.get('year')) || now.getFullYear();
    const month = Number(params.get('month')) || (now.getMonth() + 1);
    const periodType = params.get('periodType') || 'monthly';
    const collectorId = params.get('collectorId') ? Number(params.get('collectorId')) : null;

    if (collectorId) {
      const colReport = await mccService.getIndividualCollectorUkweziReport({
        ownerUserId: user.id,
        collectorId,
        periodType,
        year,
        month,
      });
      return NextResponse.json(colReport);
    }

    if (periodType === 'monthly') {
      const monthly = await mccService.getMonthlyConsolidation({
        ownerUserId: user.id,
        year,
        month,
        includeFarmers: true,
      });
      return NextResponse.json(monthly);
    }

    const summary = await mccService.getPeriodSummary({
      ownerUserId: user.id,
      periodType,
      year,
      month,
      includeFarmers: true,
    });
    return NextResponse.json(summary);
  } catch (error) {
    return respondError(error, 'Failed to load general reports.');
  }
}
