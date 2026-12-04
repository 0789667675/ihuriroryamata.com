export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';

const { getAuthenticatedUser } = require('@/lib/security/authenticate.js');
const { requireAccountType } = require('@/lib/security/account-access.js');
const { requireActiveSubscription } = require('@/lib/security/subscription-access.js');
const mccService = require('@/lib/services/mcc-service.js');

export const runtime = 'nodejs';

const respondError = (error, fallback) => NextResponse.json(
  { message: error.message || fallback, code: error.code || null },
  { status: error.statusCode || 500 }
);

export async function PUT(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTION_CENTER');
    await requireActiveSubscription(user);
    const body = await request.json();
    const result = await mccService.saveFarmerPeriodConfiguration({
      ownerUserId: user.id,
      actorId: user.id,
      collectorId: body.collectorId,
      periodType: body.periodType,
      year: body.year,
      month: body.month,
      milkPrice: body.milkPrice,
      transportRatePerLiter: body.transportRatePerLiter,
      expectedVersion: body.expectedVersion,
    });
    return NextResponse.json(result);
  } catch (error) {
    return respondError(error, 'Failed to save period configuration.');
  }
}
