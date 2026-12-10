import { NextRequest, NextResponse } from 'next/server';
import { fetchAllAssets, createAsset, withSheetLock } from '@/lib/google-sheets';
import { verifyAdmin } from '@/lib/server-auth';
import { CreateAssetInput } from '@/types/asset';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const CATEGORIES = ['Stationary', 'Decoration', 'General'] as const;

export async function GET() {
  try {
    const assets = await fetchAllAssets();
    return NextResponse.json(
      { assets },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        },
      }
    );
  } catch (err: unknown) {
    console.error('Error fetching assets:', err);
    return NextResponse.json(
      { error: 'Could not load inventory from Google Sheets. Please retry.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
  }

  try {
    const body = (await request.json().catch(() => null)) as CreateAssetInput | null;
    if (!body) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const id = typeof body.id === 'string' ? body.id.trim().slice(0, 40) : '';
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const category = body.category;

    if (!id || !name || !category) {
      return NextResponse.json(
        { error: 'Asset ID, Name, and Category are required.' },
        { status: 400 }
      );
    }
    if (!/^[A-Za-z0-9_-]+$/.test(id)) {
      return NextResponse.json(
        { error: 'Asset ID may only contain letters, numbers, hyphens, and underscores.' },
        { status: 400 }
      );
    }
    if (!CATEGORIES.includes(category)) {
      return NextResponse.json(
        { error: 'Category must be Stationary, Decoration, or General.' },
        { status: 400 }
      );
    }

    const rawTotal = String(body.totalQty ?? '').trim();
    if (!rawTotal || rawTotal.length > 60) {
      return NextResponse.json({ error: 'Total quantity is required.' }, { status: 400 });
    }
    if (/^-\d+$/.test(rawTotal)) {
      return NextResponse.json({ error: 'Total quantity cannot be negative.' }, { status: 400 });
    }

    const reqQty = Number(body.reqQty ?? 0);
    if (!Number.isInteger(reqQty) || reqQty < 0) {
      return NextResponse.json({ error: 'Requested quantity must be 0 or more.' }, { status: 400 });
    }

    const status = body.status === 'OUT' ? 'OUT' : 'IN';

    const duplicate = await withSheetLock(async () => {
      const existing = await fetchAllAssets();
      const clash = existing.find((a) => a.id.toLowerCase() === id.toLowerCase());
      if (clash) return clash;

      await createAsset({
        id,
        name,
        category,
        totalQty: /^\d+$/.test(rawTotal) ? parseInt(rawTotal, 10) : rawTotal,
        unit: typeof body.unit === 'string' ? body.unit.trim().slice(0, 30) : '',
        image: typeof body.image === 'string' ? body.image.trim().slice(0, 500) : '',
        status,
        reqBy: typeof body.reqBy === 'string' ? body.reqBy.trim().slice(0, 160) : '',
        reqQty,
      });
      return null;
    });

    if (duplicate) {
      return NextResponse.json(
        { error: `Asset ID "${id}" already exists in ${duplicate.category} (${duplicate.name}).` },
        { status: 409 }
      );
    }

    return NextResponse.json({ success: true, message: 'Asset created.' });
  } catch (err: unknown) {
    console.error('Error creating asset:', err);
    return NextResponse.json({ error: 'Could not create the asset. Please try again.' }, { status: 500 });
  }
}
