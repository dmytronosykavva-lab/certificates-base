const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 5;

const failureBuckets = new Map<string, number[]>();

function prune(timestamps: number[], now: number): number[] {
  const cutoff = now - WINDOW_MS;
  return timestamps.filter((ts) => ts > cutoff);
}

function getBucketKeys(ip: string, username: string): string[] {
  const cleanIp = ip || 'unknown';
  const cleanUser = username.trim().toLowerCase();
  const keys = [`ip:${cleanIp}`];
  if (cleanUser) {
    keys.push(`ip_user:${cleanIp}:${cleanUser}`);
  }
  return keys;
}

export function checkLoginAllowed(
  ip: string,
  username: string
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  let maxRetryAfterSec = 0;

  for (const key of getBucketKeys(ip, username)) {
    const existing = failureBuckets.get(key);
    if (!existing || existing.length === 0) continue;

    const fresh = prune(existing, now);
    if (fresh.length === 0) {
      failureBuckets.delete(key);
      continue;
    }
    failureBuckets.set(key, fresh);

    if (fresh.length >= MAX_ATTEMPTS) {
      const oldestMs = fresh[0];
      const retrySec = Math.max(1, Math.ceil((oldestMs + WINDOW_MS - now) / 1000));
      if (retrySec > maxRetryAfterSec) {
        maxRetryAfterSec = retrySec;
      }
    }
  }

  return {
    allowed: maxRetryAfterSec === 0,
    retryAfterSec: maxRetryAfterSec,
  };
}

export function recordLoginFailure(ip: string, username: string): void {
  const now = Date.now();
  for (const key of getBucketKeys(ip, username)) {
    const existing = prune(failureBuckets.get(key) ?? [], now);
    existing.push(now);
    failureBuckets.set(key, existing);
  }
}

export function clearLoginFailures(ip: string, username: string): void {
  const cleanIp = ip || 'unknown';
  const cleanUser = username.trim().toLowerCase();
  if (cleanUser) {
    failureBuckets.delete(`ip_user:${cleanIp}:${cleanUser}`);
  }
  failureBuckets.delete(`ip:${cleanIp}`);
}
