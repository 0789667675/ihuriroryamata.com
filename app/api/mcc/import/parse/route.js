export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';

const { getAuthenticatedUser } = require('@/lib/security/authenticate.js');
const { requireAccountType } = require('@/lib/security/account-access.js');
const mccImportService = require('@/lib/services/mcc-import-service.js');

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTION_CENTER');

    const formData = await request.formData();
    const file = formData.get('file');

    if (!file || typeof file === 'string') {
      return NextResponse.json({ message: 'No file uploaded.' }, { status: 400 });
    }

    const filename = file.name || 'import.xlsx';
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const parsed = await mccImportService.parseFile({ buffer, filename });
    return NextResponse.json(parsed);
  } catch (error) {
    console.error('[mcc/import/parse error]:', error);
    return NextResponse.json(
      { message: error.message || 'Failed to parse file.' },
      { status: error.statusCode || 400 }
    );
  }
}
