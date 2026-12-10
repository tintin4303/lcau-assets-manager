import { NextRequest, NextResponse } from 'next/server';
import { modifyPendingRequest, describeSkipped, PendingMutationLine } from '@/lib/google-sheets';
import { checkRateLimit, clientIp } from '@/lib/rate-limit';
import { parseReqBy } from '@/lib/requester-utils';
import { AssetCategory } from '@/types/asset';

export const dynamic = 'force-dynamic';

const CATEGORIES: AssetCategory[] = ['Stationary', 'Decoration', 'General'];
const MAX_MUTATIONS = 60;
const MAX_QTY = 9999;

/**
 * Public endpoint allowing a requester to modify their pending request
 * (update quantities, add available items, or remove items) before handover.
 *
 * Body: {
 *   reqBy: string,
 *   items: Array<{ category: AssetCategory, rowIndex: number, assetId?: string, reqQty: number }>
 * }
 */
export async function POST(request: NextRequest) {
  try {
    const retryAfter = checkRateLimit(`modify-req:${clientIp(request)}`, 30, 10 * 60 * 1000);
    if (retryAfter > 0) {
      return NextResponse.json(
        { error: 'Too many edits. Please wait a few minutes and try again.' },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const rawReqBy = typeof body.reqBy === 'string' ? body.reqBy : '';
    const parsed = parseReqBy(rawReqBy);
    if (!parsed.normalizedKey || parsed.canonical.length > 180) {
      return NextResponse.json({ error: 'Valid requester identity is required.' }, { status: 400 });
    }

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json({ error: 'No changes specified.' }, { status: 400 });
    }
    if (body.items.length > MAX_MUTATIONS) {
      return NextResponse.json(
        { error: `You can update at most ${MAX_MUTATIONS} items at once.` },
        { status: 400 }
      );
    }

    const mutations: PendingMutationLine[] = [];
    for (const raw of body.items) {
      const category = raw?.category as AssetCategory;
      const rowIndex = Number(raw?.rowIndex);
      const reqQty = Number(raw?.reqQty);
      const assetId = typeof raw?.assetId === 'string' && raw.assetId.trim() ? raw.assetId.trim() : undefined;

      if (!CATEGORIES.includes(category)) {
        return NextResponse.json({ error: 'Invalid item category.' }, { status: 400 });
      }
      if (!Number.isInteger(rowIndex) || rowIndex < 5) {
        return NextResponse.json({ error: 'Invalid item reference.' }, { status: 400 });
      }
      if (!Number.isInteger(reqQty) || reqQty < 0 || reqQty > MAX_QTY) {
        return NextResponse.json(
          { error: `Quantity must be a whole number between 0 and ${MAX_QTY}.` },
          { status: 400 }
        );
      }

      mutations.push({ category, rowIndex, assetId, reqQty });
    }

    const result = await modifyPendingRequest(parsed.canonical, mutations);
    if (!result.ok) {
      return NextResponse.json(
        {
          error: `Could not update request: ${describeSkipped(result.problems)}. The inventory has been refreshed.`,
          problems: result.problems,
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      appliedCount: result.appliedCount,
      reqBy: parsed.canonical,
    });
  } catch (error: unknown) {
    console.error('Error modifying pending request:', error);
    return NextResponse.json(
      { error: 'Unable to update your request right now. Please try again.' },
      { status: 500 }
    );
  }
}
