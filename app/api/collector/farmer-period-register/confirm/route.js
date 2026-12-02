export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';

const { getAuthenticatedUser } = require('@/lib/security/authenticate.js');
const { requireAccountType } = require('@/lib/security/account-access.js');
const mccService = require('@/lib/services/mcc-service.js');

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTOR');
    const body = await request.json();
    await mccService.confirmFarmerPeriodRegisterAsCollector({
      collectorUserId: user.id,
      registerId: body.registerId,
      expectedVersion: body.expectedVersion,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { message: error.message || 'Failed to confirm farmer register.', code: error.code || null },
      { status: error.statusCode || 500 }
    );
  }
}
