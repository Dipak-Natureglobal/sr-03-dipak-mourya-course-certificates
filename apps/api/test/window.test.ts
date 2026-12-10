import { describe, expect, it } from "vitest";
import { SlidingWindow } from "../src/auth";

describe("SlidingWindow reservations", () => {
  const make = () => {
    let t = 1_000_000;
    return { w: new SlidingWindow(3, 60_000, () => t), tick: (ms: number) => (t += ms) };
  };

  it("clearSettled removes finished failures but keeps attempts still in flight", () => {
    const { w } = make();
    const done = w.record("k");
    const inFlight = w.record("k");
    w.settle(done);
    w.clearSettled("k");
    w.record("k");
    expect(w.retryAfter("k")).toBe(0); // done is gone: 2 counted (in flight + new), limit 3
    w.record("k");
    expect(w.retryAfter("k")).toBeGreaterThan(0); // in flight still counts: 3 of 3
    w.release("k", inFlight);
    expect(w.retryAfter("k")).toBe(0);
  });

  it("release removes only the given reservation", () => {
    const { w } = make();
    const a = w.record("k");
    w.record("k");
    w.record("k");
    expect(w.retryAfter("k")).toBeGreaterThan(0);
    w.release("k", a);
    expect(w.retryAfter("k")).toBe(0);
  });

  it("entries expire after the window", () => {
    const { w, tick } = make();
    w.record("k");
    w.record("k");
    w.record("k");
    tick(60_001);
    expect(w.retryAfter("k")).toBe(0);
  });
});
