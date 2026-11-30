/**
 * `forEachLimited`: bounded concurrency that never lets a caller go on with
 * some items unchecked (used before a payout claim). Never weaken these.
 */
import { describe, expect, it } from "vitest";

import { forEachLimited } from "../lib/concurrency";

const tick = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

describe("forEachLimited", () => {
  it("runs every item, at most `limit` at a time", async () => {
    let running = 0;
    let peak = 0;
    const done: number[] = [];

    await forEachLimited(
      Array.from({ length: 11 }, (_, i) => i),
      4,
      async (item) => {
        running += 1;
        peak = Math.max(peak, running);
        await tick(5 + (item % 3));
        running -= 1;
        done.push(item);
      },
    );

    expect(peak).toBe(4);
    expect([...done].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 11 }, (_, i) => i),
    );
  });

  it("rethrows the first failure only after the running tasks finish, and starts no new ones", async () => {
    let running = 0;
    const started: number[] = [];
    const finished: number[] = [];

    const outcome = forEachLimited(
      [0, 1, 2, 3, 4, 5, 6, 7],
      3,
      async (item) => {
        started.push(item);
        running += 1;
        await tick(item === 1 ? 1 : 15);
        running -= 1;
        if (item === 1) throw new Error("provider down");
        finished.push(item);
      },
    );

    await expect(outcome).rejects.toThrow("provider down");
    /* Nothing is still running when the caller sees the error. */
    expect(running).toBe(0);
    expect([...finished].sort((a, b) => a - b)).toEqual([0, 2]);
    expect([...started].sort((a, b) => a - b)).toEqual([0, 1, 2]);
  });

  it("handles no items and refuses a nonsense limit", async () => {
    await expect(forEachLimited([], 4, () => Promise.resolve())).resolves.toBe(
      undefined,
    );
    await expect(
      forEachLimited([1], 0, () => Promise.resolve()),
    ).rejects.toThrow(RangeError);
  });
});
