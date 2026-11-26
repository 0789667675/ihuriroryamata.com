export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';

const { getAuthenticatedUser } = require('@/lib/security/authenticate.js');
const { requireAccountType } = require('@/lib/security/account-access.js');
const { requireActiveSubscription } = require('@/lib/security/subscription-access.js');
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
    const collectorId = params.get('collectorId');
    const farmerId = params.get('farmerId');
    const startDate = params.get('startDate');
    const endDate = params.get('endDate');
    const category = params.get('category');

    const financials = await mccService.listFinancials({
      ownerUserId: user.id,
      collectorId,
      farmerId,
      startDate,
      endDate,
      category,
    });
    return NextResponse.json(financials);
  } catch (error) {
    return respondError(error, 'Failed to load financial records.');
  }
}

export async function POST(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTION_CENTER');
    await requireActiveSubscription(user);

    const body = await request.json();
    const created = await mccService.recordFinancial({
      ownerUserId: user.id,
      actorId: user.id,
      input: body,
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return respondError(error, 'Failed to record financial adjustment.');
  }
}
