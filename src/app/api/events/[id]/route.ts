import { NextResponse } from 'next/server';
import { verifyRole } from '@/lib/server-auth';
import { updateEvent, deleteEvent } from '@/lib/event-storage';
import { UpdateEventInput, LCAUEvent } from '@/types/event';

export const dynamic = 'force-dynamic';

const VALID_STATUSES: LCAUEvent['status'][] = ['upcoming', 'ongoing', 'completed', 'cancelled'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifyRole(request, ['holder', 'lcvp']);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: 'Event ID is required.' }, { status: 400 });
  }

  try {
    const body = (await request.json().catch(() => null)) as UpdateEventInput | null;
    if (!body) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const patch: UpdateEventInput = {};
    if (body.name !== undefined) {
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
      if (!name) return NextResponse.json({ error: 'Event title cannot be empty.' }, { status: 400 });
      patch.name = name;
    }
    if (body.date !== undefined) {
      const date = typeof body.date === 'string' ? body.date.trim() : '';
      if (!DATE_RE.test(date) || isNaN(Date.parse(date))) {
        return NextResponse.json({ error: 'Enter a valid event date.' }, { status: 400 });
      }
      patch.date = date;
    }
    if (body.status !== undefined) {
      if (!VALID_STATUSES.includes(body.status)) {
        return NextResponse.json({ error: 'Invalid event status.' }, { status: 400 });
      }
      patch.status = body.status;
    }
    if (body.organizingFunction !== undefined && typeof body.organizingFunction === 'string') {
      patch.organizingFunction = body.organizingFunction.trim().slice(0, 40) || 'All LC';
    }
    if (body.location !== undefined && typeof body.location === 'string') {
      patch.location = body.location.trim().slice(0, 120);
    }
    if (body.description !== undefined && typeof body.description === 'string') {
      patch.description = body.description.trim().slice(0, 400);
    }

    const updated = updateEvent(id, patch);
    if (!updated) {
      return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
    }

    return NextResponse.json({ success: true, event: updated });
  } catch (err: unknown) {
    console.error('Update event error:', err);
    return NextResponse.json({ error: 'Could not update event.' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifyRole(request, ['holder', 'lcvp']);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: 'Event ID is required.' }, { status: 400 });
  }

  try {
    const ok = deleteEvent(id);
    if (!ok) {
      return NextResponse.json({ error: 'Event not found.' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    console.error('Delete event error:', err);
    return NextResponse.json({ error: 'Could not delete event.' }, { status: 500 });
  }
}
