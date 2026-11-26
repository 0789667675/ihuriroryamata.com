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
    const { recordDate, collectorId, records } = body;

    if (!recordDate) {
      return NextResponse.json({ message: 'recordDate is required.' }, { status: 400 });
    }
    if (!collectorId) {
      return NextResponse.json({ message: 'collectorId is required.' }, { status: 400 });
    }
    if (!Array.isArray(records) || records.length === 0) {
      return NextResponse.json({ message: 'records array is required.' }, { status: 400 });
    }

    const result = await mccService.batchRecordDailyMilk({
      ownerUserId: user.id,
      actorId: user.id,
      recordDate,
      collectorId: Number(collectorId),
      records,
    });

    return NextResponse.json({
      success: true,
      message: `Successfully saved ${result.createdCount} new and updated ${result.updatedCount} milk records.`,
      ...result,
    }, { status: 200 });
  } catch (error) {
    console.error('[mcc/milk/batch error]:', error);
    return NextResponse.json(
      { message: error.message || 'Failed to batch save milk records.' },
      { status: error.statusCode || 500 }
    );
  }
}
