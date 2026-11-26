export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';

const { getAuthenticatedUser } = require('@/lib/security/authenticate.js');
const { requireAccountType } = require('@/lib/security/account-access.js');
const mccService = require('@/lib/services/mcc-service.js');

export const runtime = 'nodejs';

export async function GET(request, { params }) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTION_CENTER');

    const milkId = Number(params.id);
    if (!milkId) {
      return NextResponse.json({ message: 'Invalid milk record ID.' }, { status: 400 });
    }

    const logs = await mccService.getMilkAuditLogs({
      ownerUserId: user.id,
      milkId,
    });

    return NextResponse.json(logs);
  } catch (error) {
    console.error('[mcc/milk/audit error]:', error);
    return NextResponse.json(
      { message: error.message || 'Failed to load milk audit trail.' },
      { status: error.statusCode || 500 }
    );
  }
}
