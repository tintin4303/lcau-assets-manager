import { NextRequest, NextResponse } from 'next/server';
import {
  updateAsset,
  deleteAsset,
  assertRowIdentity,
  withSheetLock,
  RowConflictError,
} from '@/lib/google-sheets';
import { verifyAdmin } from '@/lib/server-auth';
import { AssetCategory, UpdateAssetInput } from '@/types/asset';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{
    category: string;
    row: string;
  }>;
};

const CATEGORIES = ['Stationary', 'Decoration', 'General'];

function conflict(err: unknown) {
  if (err instanceof RowConflictError) {
    return NextResponse.json({ error: err.message }, { status: 409 });
  }
  return null;
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
  }

  try {
    const { category, row } = await context.params;
    const rowIndex = parseInt(row, 10);

    if (isNaN(rowIndex) || rowIndex < 5) {
      return NextResponse.json({ error: 'Invalid row index.' }, { status: 400 });
    }
    if (!CATEGORIES.includes(category)) {
      return NextResponse.json({ error: 'Invalid category.' }, { status: 400 });
    }

    const body = (await request.json().catch(() => null)) as (UpdateAssetInput & { expectedId?: string }) | null;
    if (!body) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    if (body.status && body.status !== 'IN' && body.status !== 'OUT') {
      return NextResponse.json({ error: 'Status must be IN or OUT.' }, { status: 400 });
    }
    if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 120)) {
      return NextResponse.json({ error: 'Name is required (max 120 characters).' }, { status: 400 });
    }
    if (body.reqQty !== undefined && (!Number.isInteger(Number(body.reqQty)) || Number(body.reqQty) < 0)) {
      return NextResponse.json({ error: 'Requested quantity must be 0 or more.' }, { status: 400 });
    }
    if (body.totalQty !== undefined && String(body.totalQty).trim() === '') {
      return NextResponse.json({ error: 'Total quantity is required.' }, { status: 400 });
    }

    const { expectedId, ...update } = body;

    await withSheetLock(async () => {
      await assertRowIdentity(category as AssetCategory, rowIndex, expectedId);
      await updateAsset(category as AssetCategory, rowIndex, update);
    });

    return NextResponse.json({ success: true, message: 'Asset updated successfully.' });
  } catch (err: unknown) {
    const c = conflict(err);
    if (c) return c;
    console.error('Error updating asset:', err);
    return NextResponse.json({ error: 'Could not update the asset. Please try again.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
  }

  try {
    const { category, row } = await context.params;
    const rowIndex = parseInt(row, 10);

    if (isNaN(rowIndex) || rowIndex < 5) {
      return NextResponse.json({ error: 'Invalid row index.' }, { status: 400 });
    }
    if (!CATEGORIES.includes(category)) {
      return NextResponse.json({ error: 'Invalid category.' }, { status: 400 });
    }

    const expectedId = new URL(request.url).searchParams.get('expectedId') || undefined;

    await withSheetLock(async () => {
      const snap = await assertRowIdentity(category as AssetCategory, rowIndex, expectedId);
      if (snap.status === 'OUT' || snap.reqBy) {
        throw new RowConflictError(
          `${snap.name || 'This item'} is ${snap.status === 'OUT' ? 'checked out' : 'requested'}. Return or cancel it before deleting.`
        );
      }
      await deleteAsset(category as AssetCategory, rowIndex);
    });

    return NextResponse.json({ success: true, message: 'Asset deleted successfully.' });
  } catch (err: unknown) {
    const c = conflict(err);
    if (c) return c;
    console.error('Error deleting asset:', err);
    return NextResponse.json({ error: 'Could not delete the asset. Please try again.' }, { status: 500 });
  }
}
