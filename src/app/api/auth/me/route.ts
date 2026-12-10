import { NextResponse } from 'next/server';
import { identifyRequest } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const identity = await identifyRequest(request);

  if (!identity) {
    return NextResponse.json({ authenticated: false, role: 'requester', user: null });
  }

  return NextResponse.json({
    authenticated: true,
    role: identity.role,
    user: identity,
  });
}
