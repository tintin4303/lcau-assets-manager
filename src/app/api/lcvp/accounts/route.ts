import { NextResponse } from 'next/server';
import { verifyRole } from '@/lib/server-auth';
import {
  getAccounts,
  createOrUpdateAccount,
  deleteAccount,
  toPublicAccount,
  countActiveLcvps,
} from '@/lib/holder-storage';
import { hashPassword } from '@/lib/auth-passwords';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_PASSWORD = process.env.DEFAULT_ACCOUNT_PASSWORD || 'LCAU2026!';

function denied(status: number, message: string) {
  return NextResponse.json({ error: message }, { status: status === 401 ? 401 : 403 });
}

export async function GET(request: Request) {
  const auth = await verifyRole(request, ['lcvp']);
  if (!auth.authorized) return denied(auth.status, auth.error || 'Forbidden');

  const accounts = await getAccounts();
  return NextResponse.json({ accounts: accounts.map(toPublicAccount) });
}

export async function POST(request: Request) {
  const auth = await verifyRole(request, ['lcvp']);
  if (!auth.authorized) return denied(auth.status, auth.error || 'Forbidden');

  try {
    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    const { role, assignedCategory, status, password } = body;

    if (!EMAIL_RE.test(email)) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    }
    if (role && !['holder', 'lcvp'].includes(role)) {
      return NextResponse.json({ error: 'Role must be holder or lcvp.' }, { status: 400 });
    }
    if (status && !['active', 'invited', 'disabled'].includes(status)) {
      return NextResponse.json({ error: 'Invalid account status.' }, { status: 400 });
    }
    if (password && (typeof password !== 'string' || password.trim().length < 8)) {
      return NextResponse.json(
        { error: 'Password must be at least 8 characters.' },
        { status: 400 }
      );
    }

    const accounts = await getAccounts();
    const existing = accounts.find((a) => a.email.toLowerCase() === email);

    // Never let the last active LCVP be demoted or disabled (would lock everyone out of admin tools)
    if (existing && existing.role === 'lcvp') {
      const losesLcvp = (role && role !== 'lcvp') || status === 'disabled';
      if (losesLcvp && (await countActiveLcvps(existing.id)) === 0) {
        return NextResponse.json(
          { error: 'At least one active LCVP account must remain.' },
          { status: 409 }
        );
      }
    }

    // Only hash when a password is provided (edit) or for brand-new accounts (default password)
    let hashedPassword: string | undefined;
    if (password && password.trim().length > 0) {
      hashedPassword = await hashPassword(password.trim());
    } else if (!existing) {
      hashedPassword = await hashPassword(DEFAULT_PASSWORD);
    }

    const saved = await createOrUpdateAccount({
      email,
      name: name || undefined,
      ...(hashedPassword ? { password: hashedPassword } : {}),
      role: role || existing?.role || 'holder',
      assignedCategory: typeof assignedCategory === 'string' ? assignedCategory.trim().slice(0, 120) : undefined,
      status: status || existing?.status || 'active',
    });

    return NextResponse.json({ success: true, account: toPublicAccount(saved) });
  } catch (err: unknown) {
    console.error('Account save error:', err);
    return NextResponse.json({ error: 'Could not save the account.' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const auth = await verifyRole(request, ['lcvp']);
  if (!auth.authorized) return denied(auth.status, auth.error || 'Forbidden');

  try {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Account ID is required.' }, { status: 400 });
    }

    const accounts = await getAccounts();
    const target = accounts.find((a) => a.id === id);
    if (!target) {
      return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
    }

    if (target.email.toLowerCase() === auth.user?.email?.toLowerCase()) {
      return NextResponse.json({ error: 'You cannot delete your own account.' }, { status: 409 });
    }
    if (target.role === 'lcvp' && (await countActiveLcvps(target.id)) === 0) {
      return NextResponse.json(
        { error: 'At least one active LCVP account must remain.' },
        { status: 409 }
      );
    }

    await deleteAccount(id);
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    console.error('Account delete error:', err);
    return NextResponse.json({ error: 'Could not delete the account.' }, { status: 500 });
  }
}
