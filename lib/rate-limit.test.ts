import { describe, it, expect } from "vitest";
import {
  CONTACT_SEND_LIMIT,
  CONTACT_WINDOW_MS,
  checkRateLimit,
  createRateLimiter,
  type RateLimitResult,
  type SendLog,
} from "./rate-limit";

const RULE = { limit: 3, windowMs: 1_000 };
const START = 1_000_000;

/** Runs `count` checks for one key at the same moment, threading the log. */
function sendMany(log: SendLog, key: string, count: number, now: number) {
  let current = log;
  const results: RateLimitResult[] = [];
  for (let i = 0; i < count; i++) {
    const result = checkRateLimit(current, key, now, RULE);
    current = result.log;
    results.push(result);
  }
  return { log: current, results };
}

describe("contact limit constants", () => {
  it("allows 5 sends in 10 minutes", () => {
    expect(CONTACT_SEND_LIMIT).toBe(5);
    expect(CONTACT_WINDOW_MS).toBe(10 * 60 * 1000);
  });
});

describe("checkRateLimit", () => {
  it("allows sends up to the limit and refuses the next one", () => {
    const { results } = sendMany(new Map(), "a", RULE.limit + 1, START);

    expect(results.slice(0, RULE.limit).every((r) => r.allowed)).toBe(true);
    expect(results[RULE.limit].allowed).toBe(false);
  });

  it("counts each key on its own", () => {
    const { log } = sendMany(new Map(), "a", RULE.limit, START);

    expect(checkRateLimit(log, "a", START, RULE).allowed).toBe(false);
    expect(checkRateLimit(log, "b", START, RULE).allowed).toBe(true);
  });

  it("still refuses one millisecond before the window has passed", () => {
    const { log } = sendMany(new Map(), "a", RULE.limit, START);

    const result = checkRateLimit(log, "a", START + RULE.windowMs - 1, RULE);

    expect(result.allowed).toBe(false);
  });

  it("allows again once the window has passed", () => {
    const { log } = sendMany(new Map(), "a", RULE.limit, START);

    const result = checkRateLimit(log, "a", START + RULE.windowMs, RULE);

    expect(result.allowed).toBe(true);
  });

  it("says how long until the oldest send leaves the window", () => {
    const { log } = sendMany(new Map(), "a", RULE.limit, START);

    const result = checkRateLimit(log, "a", START + 400, RULE);

    expect(result.retryAfterMs).toBe(600);
  });

  it("reports no wait when the send is allowed", () => {
    expect(checkRateLimit(new Map(), "a", START, RULE).retryAfterMs).toBe(0);
  });

  it("does not record a refused send", () => {
    const { log } = sendMany(new Map(), "a", RULE.limit + 3, START);

    expect(log.get("a")).toHaveLength(RULE.limit);
  });

  it("does not change the log it is given", () => {
    const before: SendLog = new Map([["a", [START]]]);

    checkRateLimit(before, "a", START + 1, RULE);

    expect([...before.entries()]).toEqual([["a", [START]]]);
  });

  it("drops addresses whose sends have all left the window", () => {
    const { log } = sendMany(new Map(), "old", 1, START);

    const result = checkRateLimit(log, "new", START + RULE.windowMs, RULE);

    expect(result.log.has("old")).toBe(false);
    expect(result.log.has("new")).toBe(true);
  });
});

describe("createRateLimiter", () => {
  it("keeps its own log and reads the clock it is given", () => {
    let now = START;
    const limiter = createRateLimiter(RULE, () => now);

    for (let i = 0; i < RULE.limit; i++) {
      expect(limiter.check("a").allowed).toBe(true);
    }
    expect(limiter.check("a")).toEqual({ allowed: false, retryAfterMs: 1_000 });

    now += RULE.windowMs;
    expect(limiter.check("a").allowed).toBe(true);
  });
});
