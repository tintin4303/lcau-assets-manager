import { NextResponse } from 'next/server';
import { verifyRole } from '@/lib/server-auth';
import { fetchAllAssets, transitionAssets, describeSkipped } from '@/lib/google-sheets';
import { batchUpdateHistoryStatus } from '@/lib/event-history-storage';
import { AssetCategory } from '@/types/asset';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  // Allow holder and lcvp to query requests
  const auth = await verifyRole(request, ['holder', 'lcvp']);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const assets = await fetchAllAssets();

    // Filter down to assets that have an active request or are currently checked out
    const requests = assets
      .filter((a) => {
        const hasReq = (a.reqQty && a.reqQty > 0) || (a.reqBy && a.reqBy.trim().length > 0);
        const isOut = a.status === 'OUT';
        return hasReq || isOut;
      })
      .map((a) => {
        // Classify request status
        let requestStatus: 'pending_handover' | 'checked_out' | 'unknown' = 'unknown';
        if (a.status === 'OUT') {
          requestStatus = 'checked_out';
        } else if ((a.reqQty && a.reqQty > 0) || (a.reqBy && a.reqBy.trim().length > 0)) {
          requestStatus = 'pending_handover';
        }

        return {
          ...a,
          requestStatus,
        };
      });

    return NextResponse.json({
      requests,
      userRole: auth.role,
      userEmail: auth.user?.email,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch requests' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  // Allow authorized admins (both Asset Holders and LCVP) to process handovers & returns
  const auth = await verifyRole(request, ['holder', 'lcvp']);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error || 'Unauthorized' }, { status: auth.status });
  }

  try {
    const body = await request.json().catch(() => null);
    const action = body?.action as 'handover' | 'return' | undefined;

    if (action !== 'handover' && action !== 'return') {
      return NextResponse.json({ error: 'Choose handover or return.' }, { status: 400 });
    }

    // Support both batch items array and single item
    const rawItems: Array<{ category: AssetCategory; rowIndex: number; assetId?: string }> =
      Array.isArray(body.items) && body.items.length > 0
        ? body.items
        : body.category && body.rowIndex
        ? [{ category: body.category, rowIndex: body.rowIndex, assetId: body.assetId }]
        : [];

    if (rawItems.length === 0) {
      return NextResponse.json({ error: 'Select at least one item.' }, { status: 400 });
    }
    if (rawItems.length > 200) {
      return NextResponse.json({ error: 'Too many items in one action.' }, { status: 400 });
    }

    const targetItems = [];
    for (const item of rawItems) {
      const rowIndex = Number(item.rowIndex);
      if (!['Stationary', 'Decoration', 'General'].includes(item.category) || !Number.isInteger(rowIndex) || rowIndex < 5) {
        return NextResponse.json({ error: 'One of the selected items is invalid.' }, { status: 400 });
      }
      targetItems.push({
        category: item.category,
        rowIndex,
        assetId: typeof item.assetId === 'string' ? item.assetId : undefined,
      });
    }

    const { applied, skipped } = await transitionAssets(
      targetItems,
      action === 'handover' ? 'OUT' : 'IN',
      'handover'
    );

    if (applied.length === 0) {
      return NextResponse.json(
        { error: `Nothing was updated: ${describeSkipped(skipped)}.`, skipped },
        { status: 409 }
      );
    }

    batchUpdateHistoryStatus(applied, action === 'handover' ? 'loaned' : 'returned');

    const verb = action === 'handover' ? 'Handed over' : 'Checked in';
    const noun = applied.length === 1 ? 'item' : 'items';
    return NextResponse.json({
      success: true,
      message:
        skipped.length > 0
          ? `${verb} ${applied.length} ${noun}. Skipped ${skipped.length}: ${describeSkipped(skipped)}.`
          : `${verb} ${applied.length} ${noun}.`,
      count: applied.length,
      skipped,
      action,
    });
  } catch (err: unknown) {
    console.error('Error processing request action:', err);
    return NextResponse.json(
      { error: 'Could not update the items. Please try again.' },
      { status: 500 }
    );
  }
}
