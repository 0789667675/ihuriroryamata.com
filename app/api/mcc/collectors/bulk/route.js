export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';

const { getAuthenticatedUser } = require('@/lib/security/authenticate.js');
const { requireAccountType } = require('@/lib/security/account-access.js');
const { requireActiveSubscription } = require('@/lib/security/subscription-access.js');
const mccService = require('@/lib/services/mcc-service.js');
const mccImportService = require('@/lib/services/mcc-import-service.js');

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTION_CENTER');
    await requireActiveSubscription(user);

    const body = await request.json();
    const collectors = Array.isArray(body.collectors) ? body.collectors : [];
    const validateOnly = Boolean(body.validateOnly);

    if (collectors.length === 0) {
      return NextResponse.json({ message: 'No collector data provided.' }, { status: 400 });
    }

    const existingCollectors = await mccService.listCollectors({ ownerUserId: user.id });

    const validation = mccImportService.validateCollectors({
      collectors,
      existingCollectors,
    });

    if (validateOnly) {
      return NextResponse.json(validation);
    }

    const rowsToInsert = validation.rows.filter((r) => r.isValid);

    if (rowsToInsert.length === 0) {
      return NextResponse.json({
        message: 'No valid collectors found to import.',
        summary: {
          total: validation.total,
          imported: 0,
          errors: validation.errorCount,
        },
        rows: validation.rows,
      }, { status: 400 });
    }

    const result = await mccService.createCollectorsBulk({
      ownerUserId: user.id,
      collectors: rowsToInsert,
    });

    return NextResponse.json({
      success: true,
      summary: {
        total: validation.total,
        imported: result.count,
        errors: validation.errorCount,
      },
      created: result.created,
      skipped: result.skipped,
      rows: validation.rows,
    }, { status: 201 });
  } catch (error) {
    console.error('[mcc/collectors/bulk error]:', error);
    return NextResponse.json(
      { message: error.message || 'Failed to import collectors.' },
      { status: error.statusCode || 500 }
    );
  }
}
