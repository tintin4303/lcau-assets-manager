import { NextRequest, NextResponse } from 'next/server';
import { submitAssetRequests, describeSkipped } from '@/lib/google-sheets';
import { logBatchRequests } from '@/lib/event-history-storage';
import { checkRateLimit, clientIp } from '@/lib/rate-limit';
import { AssetCategory } from '@/types/asset';

export const dynamic = 'force-dynamic';

const CATEGORIES = ['Stationary', 'Decoration', 'General'];
const MAX_ITEMS = 50;
const MAX_QTY = 9999;

/** Trim, collapse whitespace, drop control chars, and remove the "/" field separator. */
function cleanField(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\//g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Public endpoint: members submit a basket of items.
 * Body: { name, func, event, items: [{ category, rowIndex, reqQty, assetId?, name? }] }
 */
export async function POST(request: NextRequest) {
  try {
    const wait = checkRateLimit(`request:${clientIp(request)}`, 20, 10 * 60 * 1000);
    if (wait > 0) {
      return NextResponse.json(
        { error: `Too many requests. Please try again in ${Math.ceil(wait / 60)} minute(s).` },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
    }

    let name = cleanField(body.name, 60);
    let func = cleanField(body.func, 40);
    let event = cleanField(body.event, 80);

    // Backwards-compatible fallback when combined `reqBy` ("Name / Func / Event") is sent
    if ((!name || !func || !event) && typeof body.reqBy === 'string') {
      const parts = body.reqBy.split('/').map((p: string) => p.trim());
      name = name || cleanField(parts[0], 60);
      func = func || cleanField(parts[1], 40);
      event = event || cleanField(parts.slice(2).join(' - '), 80);
    }

    if (!name || !func || !event) {
      return NextResponse.json(
        { error: 'Please enter your name, function, and event.' },
        { status: 400 }
      );
    }

    const items = body.items;
    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'Add at least one item to request.' }, { status: 400 });
    }
    if (items.length > MAX_ITEMS) {
      return NextResponse.json(
        { error: `You can request up to ${MAX_ITEMS} items at a time.` },
        { status: 400 }
      );
    }

    const lines = [];
    for (const item of items) {
      const rowIndex = Number(item?.rowIndex);
      const reqQty = Number(item?.reqQty);

      if (!CATEGORIES.includes(item?.category) || !Number.isInteger(rowIndex) || rowIndex < 5) {
        return NextResponse.json({ error: 'One of the items is invalid. Refresh and try again.' }, { status: 400 });
      }
      if (!Number.isInteger(reqQty) || reqQty < 1 || reqQty > MAX_QTY) {
        return NextResponse.json({ error: 'Quantities must be whole numbers of 1 or more.' }, { status: 400 });
      }

      lines.push({
        category: item.category as AssetCategory,
        rowIndex,
        reqQty,
        assetId: typeof item.assetId === 'string' ? item.assetId.slice(0, 40) : undefined,
      });
    }

    const reqBy = `${name} / ${func} / ${event}`;
    const result = await submitAssetRequests(reqBy, lines);

    if (!result.ok) {
      return NextResponse.json(
        {
          error: `Some items can't be requested: ${describeSkipped(result.problems)}.`,
          problems: result.problems,
        },
        { status: 409 }
      );
    }

    logBatchRequests(
      reqBy,
      items.map((i: { category: string; rowIndex: number; reqQty: number; assetId?: string; name?: string }) => ({
        category: i.category,
        rowIndex: Number(i.rowIndex),
        reqQty: Number(i.reqQty),
        assetId: typeof i.assetId === 'string' ? i.assetId.slice(0, 40) : undefined,
        name: typeof i.name === 'string' ? i.name.slice(0, 100) : undefined,
      }))
    );

    return NextResponse.json({
      success: true,
      message: `Requested ${lines.length} ${lines.length === 1 ? 'item' : 'items'}.`,
    });
  } catch (err: unknown) {
    console.error('Error processing batch request:', err);
    return NextResponse.json(
      { error: 'We could not submit your request. Please try again.' },
      { status: 500 }
    );
  }
}
