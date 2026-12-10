import { NextRequest, NextResponse } from 'next/server';
import { transitionAssets, describeSkipped } from '@/lib/google-sheets';
import { verifyAdmin } from '@/lib/server-auth';
import { batchUpdateHistoryStatus } from '@/lib/event-history-storage';
import { AssetCategory } from '@/types/asset';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error || 'Unauthorized' }, { status: auth.status || 401 });
  }

  try {
    const body = await request.json().catch(() => null);
    const items = body?.items as Array<{ category: AssetCategory; rowIndex: number; assetId?: string }> | undefined;
    const status = body?.status as 'IN' | 'OUT' | undefined;

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'Select at least one item.' }, { status: 400 });
    }
    if (items.length > 200) {
      return NextResponse.json({ error: 'Too many items in one action.' }, { status: 400 });
    }
    if (status !== 'IN' && status !== 'OUT') {
      return NextResponse.json({ error: 'Status must be IN or OUT.' }, { status: 400 });
    }

    const targets = [];
    for (const item of items) {
      const rowIndex = Number(item.rowIndex);
      if (!['Stationary', 'Decoration', 'General'].includes(item.category) || !Number.isInteger(rowIndex) || rowIndex < 5) {
        return NextResponse.json({ error: 'One of the selected items is invalid.' }, { status: 400 });
      }
      targets.push({
        category: item.category,
        rowIndex,
        assetId: typeof item.assetId === 'string' ? item.assetId : undefined,
      });
    }

    const { applied, skipped } = await transitionAssets(targets, status, 'direct');

    if (applied.length === 0) {
      return NextResponse.json(
        { error: `Nothing was updated: ${describeSkipped(skipped)}.`, skipped },
        { status: 409 }
      );
    }

    batchUpdateHistoryStatus(applied, status === 'OUT' ? 'loaned' : 'returned');

    const noun = applied.length === 1 ? 'item' : 'items';
    return NextResponse.json({
      success: true,
      message:
        skipped.length > 0
          ? `Marked ${applied.length} ${noun} ${status}. Skipped ${skipped.length}: ${describeSkipped(skipped)}.`
          : `Marked ${applied.length} ${noun} ${status}.`,
      updatedCount: applied.length,
      skipped,
      status,
    });
  } catch (err: unknown) {
    console.error('Error in batch status update:', err);
    return NextResponse.json({ error: 'Could not update the items. Please try again.' }, { status: 500 });
  }
}
