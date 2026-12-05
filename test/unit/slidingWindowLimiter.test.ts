import { describe, expect, it } from "vitest";
import { SlidingWindowLimiter } from "../../src/shared/slidingWindowLimiter";

const createLimiter = () => {
  let now = 0;
  const limiter = new SlidingWindowLimiter<string>({ minIntervalMs: 5, maxEvents: 3, windowMs: 100, now: () => now });
  return { limiter, advance: (ms: number) => (now += ms) };
};

describe("SlidingWindowLimiter", () => {
  it("refuse un évènement trop rapproché du précédent", () => {
    const { limiter, advance } = createLimiter();
    expect(limiter.tryAcquire("a")).toBe(true);
    advance(4);
    expect(limiter.tryAcquire("a")).toBe(false);
    advance(1);
    expect(limiter.tryAcquire("a")).toBe(true);
  });

  it("plafonne le nombre d'évènements sur la fenêtre puis libère", () => {
    const { limiter, advance } = createLimiter();
    for (let i = 0; i < 3; i++) {
      expect(limiter.tryAcquire("a")).toBe(true);
      advance(10);
    }
    expect(limiter.tryAcquire("a")).toBe(false);
    advance(100);
    expect(limiter.tryAcquire("a")).toBe(true);
  });

  it("compte chaque clé séparément", () => {
    const { limiter } = createLimiter();
    expect(limiter.tryAcquire("a")).toBe(true);
    expect(limiter.tryAcquire("b")).toBe(true);
  });
});
