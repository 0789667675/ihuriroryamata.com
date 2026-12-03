export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';

const { getAuthenticatedUser } = require('@/lib/security/authenticate.js');
const { requireAccountType } = require('@/lib/security/account-access.js');
const { requireActiveSubscription } = require('@/lib/security/subscription-access.js');
const mccService = require('@/lib/services/mcc-service.js');

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTION_CENTER');
    await requireActiveSubscription(user);
    const body = await request.json();
    await mccService.recordCollectorPhysicalSignature({
      ownerUserId: user.id,
      actorId: user.id,
      registerId: body.registerId,
      expectedVersion: body.expectedVersion,
    });
    return NextResponse.json({ ok: true, collectorSignatureRecorded: true });
  } catch (error) {
    return NextResponse.json(
      { message: error.message || 'Failed to record the Collector signature.', code: error.code || null },
      { status: error.statusCode || 500 }
    );
  }
}
