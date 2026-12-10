import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * Daily keep-alive endpoint triggered by Vercel Cron (`vercel.json`) to prevent
 * the Supabase Free-tier project from auto-pausing after 7 days of inactivity.
 *
 * Executes an authenticated PostgREST table query (and a direct Prisma SELECT 1
 * when DATABASE_URL is present), registering active database & API traffic.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authHeader = request.headers.get('authorization');
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json(
      { ok: false, error: 'Supabase environment variables are not configured.' },
      { status: 500 }
    );
  }

  const startedAt = Date.now();

  try {
    const sb = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Authenticated PostgREST query (hits Postgres even if table is empty or unexposed)
    const { error: restError } = await sb.from('holder_assignments').select('category').limit(1);

    // Treat PostgREST schema/RLS responses (PGRST*) as proof that PostgREST + Postgres responded;
    // only network / 5xx gateway errors indicate the instance is down.
    const restReachable =
      !restError ||
      (typeof restError.code === 'string' &&
        (restError.code.startsWith('PGRST') || restError.code === '42501' || restError.code === '42P01'));

    // 2. Direct Postgres query via Prisma if DATABASE_URL is configured
    let dbPing: 'ok' | 'skipped' = 'skipped';
    if (process.env.DATABASE_URL) {
      await prisma.$queryRaw`SELECT 1`;
      dbPing = 'ok';
    }

    const latencyMs = Date.now() - startedAt;

    if (!restReachable) {
      return NextResponse.json(
        {
          ok: false,
          error: restError?.message || 'Supabase PostgREST unreachable',
          latencyMs,
          checkedAt: new Date().toISOString(),
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      postgrest: restError ? `reachable (${restError.code})` : 'ok',
      postgres: dbPing,
      latencyMs,
      checkedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Supabase ping failed',
        latencyMs: Date.now() - startedAt,
        checkedAt: new Date().toISOString(),
      },
      { status: 502 }
    );
  }
}
