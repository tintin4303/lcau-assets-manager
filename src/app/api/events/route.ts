import { NextResponse } from 'next/server';
import { verifyRole } from '@/lib/server-auth';
import { getEvents, getUpcomingEvents, createEvent } from '@/lib/event-storage';
import { CreateEventInput, LCAUEvent } from '@/types/event';

export const dynamic = 'force-dynamic';

const VALID_STATUSES: LCAUEvent['status'][] = ['upcoming', 'ongoing', 'completed', 'cancelled'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const filter = searchParams.get('filter');

  if (filter === 'upcoming') {
    return NextResponse.json({ events: getUpcomingEvents() });
  }

  const auth = await verifyRole(request, ['holder', 'lcvp']);
  if (!auth.authorized) {
    return NextResponse.json({ events: getUpcomingEvents() });
  }

  return NextResponse.json({ events: getEvents(), userRole: auth.role });
}

export async function POST(request: Request) {
  const auth = await verifyRole(request, ['holder', 'lcvp']);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = (await request.json().catch(() => null)) as CreateEventInput | null;
    if (!body) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const date = typeof body.date === 'string' ? body.date.trim() : '';

    if (!name || !date) {
      return NextResponse.json({ error: 'Event title and date are required.' }, { status: 400 });
    }
    if (!DATE_RE.test(date) || isNaN(Date.parse(date))) {
      return NextResponse.json({ error: 'Enter a valid event date.' }, { status: 400 });
    }

    const status = body.status && VALID_STATUSES.includes(body.status) ? body.status : 'upcoming';

    const existing = getEvents().find(
      (e) => e.name.toLowerCase() === name.toLowerCase() && e.date === date
    );
    if (existing) {
      return NextResponse.json(
        { error: `An event named "${name}" on ${date} already exists.` },
        { status: 409 }
      );
    }

    const created = createEvent(
      {
        name,
        date,
        organizingFunction: typeof body.organizingFunction === 'string' && body.organizingFunction.trim()
          ? body.organizingFunction.trim().slice(0, 40)
          : 'All LC',
        location: typeof body.location === 'string' ? body.location.trim().slice(0, 120) : '',
        description: typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '',
        status,
      },
      auth.user?.email
    );

    return NextResponse.json({ success: true, event: created });
  } catch (err: unknown) {
    console.error('Create event error:', err);
    return NextResponse.json({ error: 'Could not create event.' }, { status: 500 });
  }
}
