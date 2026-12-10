import { NextResponse } from 'next/server';
import { verifyRole } from '@/lib/server-auth';
import { getHolderAssignments, updateHolderAssignment } from '@/lib/holder-storage';
import { hashPassword } from '@/lib/auth-passwords';

export const dynamic = 'force-dynamic';

const VALID_CATEGORIES = ['Stationary', 'Decoration', 'General'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_PASSWORD = process.env.DEFAULT_ACCOUNT_PASSWORD || 'LCAU2026!';

export async function GET(request: Request) {
  const auth = await verifyRole(request, ['lcvp']);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || 'Forbidden' },
      { status: auth.status === 401 ? 401 : 403 }
    );
  }

  return NextResponse.json({ assignments: await getHolderAssignments(), userRole: auth.role });
}

export async function PUT(request: Request) {
  const auth = await verifyRole(request, ['lcvp']);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.error || 'Forbidden' },
      { status: auth.status === 401 ? 401 : 403 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const category = typeof body?.category === 'string' ? body.category.trim() : '';
    const holderName = typeof body?.holderName === 'string' ? body.holderName.trim().slice(0, 80) : '';
    const holderEmail = typeof body?.holderEmail === 'string' ? body.holderEmail.trim().toLowerCase() : '';
    const storageLocation = typeof body?.storageLocation === 'string' ? body.storageLocation.trim().slice(0, 120) : '';

    if (!VALID_CATEGORIES.includes(category)) {
      return NextResponse.json({ error: 'Valid category is required.' }, { status: 400 });
    }
    if (!holderName) {
      return NextResponse.json({ error: 'Holder name is required.' }, { status: 400 });
    }
    if (!EMAIL_RE.test(holderEmail)) {
      return NextResponse.json({ error: 'Enter a valid holder email.' }, { status: 400 });
    }
    if (!storageLocation) {
      return NextResponse.json({ error: 'Storage location is required.' }, { status: 400 });
    }

    const defaultPwHash = await hashPassword(DEFAULT_PASSWORD);
    const updated = await updateHolderAssignment(
      {
        category,
        holderName,
        holderEmail,
        storageLocation,
      },
      defaultPwHash
    );

    return NextResponse.json({ success: true, assignment: updated });
  } catch (err: unknown) {
    console.error('Holder update error:', err);
    return NextResponse.json({ error: 'Could not update holder assignment.' }, { status: 500 });
  }
}
