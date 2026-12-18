/** Sends allowed from one client address per window. */
export const CONTACT_SEND_LIMIT = 5;
/** Length of the sliding window: 10 minutes. */
export const CONTACT_WINDOW_MS = 10 * 60 * 1000;

/** Send times (ms since epoch) per client address, oldest first. */
export type SendLog = ReadonlyMap<string, readonly number[]>;

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  /** Milliseconds until the next send is allowed; 0 when allowed. */
  retryAfterMs: number;
}

export interface RateLimitResult extends RateLimitDecision {
  log: SendLog;
}

/** Copies the log without sends older than the window, dropping empty keys. */
function pruneLog(log: SendLog, now: number, windowMs: number): Map<string, readonly number[]> {
  const pruned = new Map<string, readonly number[]>();
  for (const [key, times] of log) {
    const recent = times.filter((t) => now - t < windowMs);
    if (recent.length > 0) pruned.set(key, recent);
  }
  return pruned;
}

/**
 * Sliding-window limit. Pure: returns a new log and never changes the one
 * it is given. A refused send is not recorded.
 */
export function checkRateLimit(
  log: SendLog,
  key: string,
  now: number,
  rule: RateLimitRule,
): RateLimitResult {
  const pruned = pruneLog(log, now, rule.windowMs);
  const recent = pruned.get(key) ?? [];

  if (recent.length >= rule.limit) {
    return { allowed: false, retryAfterMs: recent[0] + rule.windowMs - now, log: pruned };
  }

  pruned.set(key, [...recent, now]);
  return { allowed: true, retryAfterMs: 0, log: pruned };
}

/** Holds one log in memory (per server instance) and reads the given clock. */
export function createRateLimiter(rule: RateLimitRule, clock: () => number = Date.now) {
  let log: SendLog = new Map();
  return {
    check(key: string): RateLimitDecision {
      const { allowed, retryAfterMs, log: next } = checkRateLimit(log, key, clock(), rule);
      log = next;
      return { allowed, retryAfterMs };
    },
  };
}
