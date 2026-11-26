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
    const farmers = Array.isArray(body.farmers) ? body.farmers : [];
    const defaultCollectorId = body.defaultCollectorId ? Number(body.defaultCollectorId) : null;
    const validateOnly = Boolean(body.validateOnly);

    if (farmers.length === 0) {
      return NextResponse.json({ message: 'No farmer data provided.' }, { status: 400 });
    }

    // Load existing collectors & farmers for validation
    const collectors = await mccService.listCollectors({ ownerUserId: user.id });
    const existingFarmersResult = await mccService.listFarmers({ ownerUserId: user.id, limit: 5000 });
    const existingFarmers = existingFarmersResult.data || [];

    const validation = mccImportService.validateFarmers({
      farmers,
      collectors,
      existingFarmers,
      defaultCollectorId,
    });

    if (validateOnly) {
      return NextResponse.json(validation);
    }

    // Perform bulk insertion for valid non-duplicate rows
    const rowsToInsert = validation.rows.filter((r) => r.isValid && !r.isDuplicate);

    if (rowsToInsert.length === 0) {
      return NextResponse.json({
        message: 'No valid new farmers found to import.',
        summary: {
          total: validation.total,
          imported: 0,
          duplicates: validation.duplicateCount,
          errors: validation.errorCount,
        },
        rows: validation.rows,
      }, { status: 400 });
    }

    const result = await mccService.createFarmersBulk({
      ownerUserId: user.id,
      farmers: rowsToInsert,
      defaultCollectorId,
    });

    return NextResponse.json({
      success: true,
      summary: {
        total: validation.total,
        imported: result.count,
        duplicates: validation.duplicateCount,
        errors: validation.errorCount,
      },
      created: result.created,
      skipped: result.skipped,
      rows: validation.rows,
    }, { status: 201 });
  } catch (error) {
    console.error('[mcc/farmers/bulk error]:', error);
    return NextResponse.json(
      { message: error.message || 'Failed to import farmers.' },
      { status: error.statusCode || 500 }
    );
  }
}
