interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

/**
 * Minimal in-memory fixed-window rate limiter (per server instance).
 * Returns the seconds to wait when the limit is exceeded, otherwise 0.
 */
export function checkRateLimit(key: string, max: number, windowMs: number): number {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return 0;
  }

  bucket.count += 1;
  if (bucket.count > max) {
    return Math.ceil((bucket.resetAt - now) / 1000);
  }
  return 0;
}

export function clientIp(request: Request): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
}
