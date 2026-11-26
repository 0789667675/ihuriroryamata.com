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

export async function POST(request, { params }) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTION_CENTER');
    await requireActiveSubscription(user);

    const body = await request.json();
    const payment = await mccService.recordPayrollPayment({
      ownerUserId: user.id,
      actorId: user.id,
      payrollId: params.id,
      input: body,
    });
    return NextResponse.json(payment);
  } catch (error) {
    return respondError(error, 'Failed to record payroll payment.');
  }
}
