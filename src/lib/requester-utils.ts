export interface ParsedReqBy {
  raw: string;
  canonical: string;
  normalizedKey: string;
  requester: string;
  func: string;
  eventName: string;
}

/**
 * Normalizes and parses `Req By` strings such as:
 * - "Perry / MX / LCC"
 * - "Perry/ MX/ LCC" (older manual entries)
 * - "Klaus/ GV Booth"
 */
export function parseReqBy(raw?: string | null): ParsedReqBy {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return {
      raw: '',
      canonical: '',
      normalizedKey: '',
      requester: '',
      func: '',
      eventName: '',
    };
  }

  const parts = trimmed
    .split('/')
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const canonical = parts.join(' / ');
  const normalizedKey = parts.map((p) => p.toLowerCase()).join(' / ');

  if (parts.length >= 3) {
    return {
      raw: trimmed,
      canonical,
      normalizedKey,
      requester: parts[0],
      func: parts[1],
      eventName: parts.slice(2).join(' / '),
    };
  }

  if (parts.length === 2) {
    return {
      raw: trimmed,
      canonical,
      normalizedKey,
      requester: parts[0],
      func: '',
      eventName: parts[1],
    };
  }

  return {
    raw: trimmed,
    canonical,
    normalizedKey,
    requester: parts[0] || trimmed,
    func: '',
    eventName: '',
  };
}

export function normalizeReqByKey(raw?: string | null): string {
  return parseReqBy(raw).normalizedKey;
}

/**
 * Compact label for asset cards so members immediately see WHO / WHICH EVENT
 * an item is pending for (e.g. "Perry · LCC (4)" or "Klaus · GV Booth (1)").
 */
export function formatPendingSummary(reqBy?: string | null, reqQty?: number): string {
  const parsed = parseReqBy(reqBy);
  if (!parsed.requester) {
    return reqQty && reqQty > 0 ? `Pending (${reqQty})` : 'Pending';
  }

  const who =
    parsed.eventName && parsed.eventName.toLowerCase() !== parsed.requester.toLowerCase()
      ? `${parsed.requester} · ${parsed.eventName}`
      : parsed.requester;

  return reqQty && reqQty > 0 ? `${who} (${reqQty})` : who;
}
