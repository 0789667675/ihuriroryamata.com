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

export async function POST(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTION_CENTER');
    await requireActiveSubscription(user);

    const body = await request.json();
    const { periodType, year, month, notes } = body;
    if (!periodType || !year || !month) {
      return NextResponse.json({ message: 'periodType, year, and month are required.' }, { status: 400 });
    }

    const approved = await mccService.approvePeriod({
      ownerUserId: user.id,
      actorId: user.id,
      periodType,
      year: Number(year),
      month: Number(month),
      notes: notes || '',
    });
    return NextResponse.json(approved);
  } catch (error) {
    return respondError(error, 'Failed to approve accounting period.');
  }
}
