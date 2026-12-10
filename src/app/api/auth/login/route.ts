import { NextResponse } from 'next/server';
import { getAccounts } from '@/lib/holder-storage';
import { verifyPassword } from '@/lib/auth-passwords';
import { signToken } from '@/lib/auth-token';

export const dynamic = 'force-dynamic';

// Simple in-memory brute-force protection: 5 failures per ip+email => 15 min lockout.
const MAX_FAILURES = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; lockedUntil: number }>();

function throttleKey(request: Request, email: string): string {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  return `${ip}|${email.toLowerCase()}`;
}

const INVALID = { error: 'Incorrect email or password.' };

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
    }

    const key = throttleKey(request, email);
    const record = failures.get(key);
    if (record && record.lockedUntil > Date.now()) {
      const minutes = Math.ceil((record.lockedUntil - Date.now()) / 60000);
      return NextResponse.json(
        { error: `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` },
        { status: 429 }
      );
    }

    const accounts = await getAccounts();
    const user = accounts.find((a) => a.email.toLowerCase() === email.toLowerCase());
    const valid = !!user && !!user.password && (await verifyPassword(password, user.password));

    if (!user || !valid) {
      const lockExpired = !!record && record.lockedUntil > 0 && record.lockedUntil <= Date.now();
      const count = (lockExpired ? 0 : record?.count ?? 0) + 1;
      failures.set(key, {
        count,
        lockedUntil: count >= MAX_FAILURES ? Date.now() + LOCKOUT_MS : 0,
      });
      // Same message for unknown email and wrong password (no account enumeration)
      return NextResponse.json(INVALID, { status: 401 });
    }

    if (user.status === 'disabled') {
      return NextResponse.json(
        { error: 'This account has been disabled. Please contact LCVP.' },
        { status: 403 }
      );
    }

    failures.delete(key);

    const token = signToken({ id: user.id, email: user.email, name: user.name });

    return NextResponse.json({
      success: true,
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        assignedCategory: user.assignedCategory,
      },
    });
  } catch (err: unknown) {
    console.error('Login error:', err);
    return NextResponse.json(
      { error: 'Sign-in is temporarily unavailable. Please try again.' },
      { status: 500 }
    );
  }
}
