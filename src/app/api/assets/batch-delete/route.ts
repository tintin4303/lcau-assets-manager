import { NextRequest, NextResponse } from 'next/server';
import {
  deleteAsset,
  readRowSnapshots,
  rowKey,
  withSheetLock,
} from '@/lib/google-sheets';
import { verifyAdmin } from '@/lib/server-auth';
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

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'Select at least one item.' }, { status: 400 });
    }
    if (items.length > 100) {
      return NextResponse.json({ error: 'Delete up to 100 items at a time.' }, { status: 400 });
    }

    const refs: Array<{ category: AssetCategory; rowIndex: number; assetId?: string }> = [];
    for (const item of items) {
      const rowIndex = Number(item.rowIndex);
      if (!['Stationary', 'Decoration', 'General'].includes(item.category) || !Number.isInteger(rowIndex) || rowIndex < 5) {
        return NextResponse.json({ error: 'One of the selected items is invalid.' }, { status: 400 });
      }
      refs.push({ category: item.category, rowIndex, assetId: item.assetId });
    }

    const result = await withSheetLock(async () => {
      const snaps = await readRowSnapshots(refs);
      const deletable: typeof refs = [];
      const skipped: Array<{ name: string; reason: string }> = [];

      for (const ref of refs) {
        const snap = snaps.get(rowKey(ref));
        const label = snap?.name || ref.assetId || `row ${ref.rowIndex}`;
        if (!snap || (!snap.id && !snap.name)) skipped.push({ name: label, reason: 'no longer exists' });
        else if (ref.assetId && snap.id !== ref.assetId) skipped.push({ name: label, reason: 'moved (refresh the list)' });
        else if (snap.status === 'OUT' || snap.reqBy) skipped.push({ name: label, reason: 'is checked out or requested' });
        else deletable.push(ref);
      }

      // Delete bottom-up per category so earlier row indexes stay valid
      const byCategory: Record<string, number[]> = {};
      for (const ref of deletable) {
        (byCategory[ref.category] ||= []).push(ref.rowIndex);
      }
      for (const [cat, rows] of Object.entries(byCategory)) {
        for (const row of rows.sort((a, b) => b - a)) {
          await deleteAsset(cat as AssetCategory, row);
        }
      }

      return { deleted: deletable.length, skipped };
    });

    if (result.deleted === 0) {
      return NextResponse.json(
        {
          error: `Nothing was deleted: ${result.skipped.slice(0, 3).map((s) => `${s.name} ${s.reason}`).join('; ')}.`,
          skipped: result.skipped,
        },
        { status: 409 }
      );
    }

    const noun = result.deleted === 1 ? 'item' : 'items';
    return NextResponse.json({
      success: true,
      message:
        result.skipped.length > 0
          ? `Deleted ${result.deleted} ${noun}. Skipped ${result.skipped.length}: ${result.skipped
              .slice(0, 3)
              .map((s) => `${s.name} ${s.reason}`)
              .join('; ')}.`
          : `Deleted ${result.deleted} ${noun}.`,
      deletedCount: result.deleted,
      skipped: result.skipped,
    });
  } catch (err: unknown) {
    console.error('Error in batch asset deletion:', err);
    return NextResponse.json({ error: 'Could not delete the items. Please try again.' }, { status: 500 });
  }
}
