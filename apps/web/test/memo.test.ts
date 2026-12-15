import { describe, expect, it } from "vitest";
import { memoFor } from "../lib/server/memo";

describe("memoFor", () => {
  it("shares one answer between callers inside the window", async () => {
    let now = 0;
    let calls = 0;
    const remember = memoFor<number>(3000, () => now);
    const produce = async () => ++calls;
    const [a, b] = await Promise.all([remember("t", produce), remember("t", produce)]);
    now = 2999;
    const c = await remember("t", produce);
    expect([a, b, c, calls]).toEqual([1, 1, 1, 1]);
  });

  it("asks again once the window has passed", async () => {
    let now = 0;
    let calls = 0;
    const remember = memoFor<number>(3000, () => now);
    const produce = async () => ++calls;
    await remember("t", produce);
    now = 3000;
    expect(await remember("t", produce)).toBe(2);
  });

  it("keeps keys apart", async () => {
    const remember = memoFor<string>(3000, () => 0);
    expect(await remember("a", async () => "A")).toBe("A");
    expect(await remember("b", async () => "B")).toBe("B");
  });

  it("does not keep a failure", async () => {
    let calls = 0;
    const remember = memoFor<number>(3000, () => 0);
    await expect(remember("t", async () => { calls++; throw new Error("boom"); })).rejects.toThrow("boom");
    await Promise.resolve();
    expect(await remember("t", async () => ++calls)).toBe(2);
  });
});
