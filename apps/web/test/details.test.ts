import { describe, expect, it } from "vitest";
import { decodeDetails, encodeDetails, hashDetails, normalizeDetails } from "../lib/details";

const details = normalizeDetails({ description: "  Logo   design, 2 rounds ", reference: "INV-014" });

describe("invoice details", () => {
  it("normalizes whitespace and requires a description", () => {
    expect(details).toEqual({ description: "Logo design, 2 rounds", reference: "INV-014" });
    expect(() => normalizeDetails({ description: "   " })).toThrow();
    expect(() => normalizeDetails({ description: "x".repeat(141) })).toThrow();
    expect(() => normalizeDetails({ description: "ok", reference: "r".repeat(41) })).toThrow();
  });

  it("survives a round trip through a link, including non-Latin text", () => {
    const naira = normalizeDetails({ description: "Àkàrà ₦500 — café ☕", reference: "é/ü" });
    expect(decodeDetails(encodeDetails(naira))).toEqual(naira);
    expect(decodeDetails(encodeDetails(details))).toEqual(details);
    expect(encodeDetails(naira)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("hashes to 32 bytes, stably, and any change alters the hash", async () => {
    const h = await hashDetails(details);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashDetails({ ...details })).toBe(h);
    expect(await hashDetails({ ...details, description: "Logo design, 3 rounds" })).not.toBe(h);
    expect(await hashDetails({ ...details, reference: "INV-015" })).not.toBe(h);
    // Moving text between fields must not collide.
    expect(await hashDetails({ description: "a", reference: "b" })).not.toBe(
      await hashDetails({ description: "a\",\"b", reference: "" }),
    );
  });

  it("returns null for a missing or malformed link parameter", () => {
    for (const bad of [null, undefined, "", "!!!", "e30", "WyJvbmx5LW9uZSJd", "x".repeat(2000)]) {
      expect(decodeDetails(bad)).toBeNull();
    }
    // Valid base64 and JSON, wrong types.
    expect(decodeDetails(btoa(JSON.stringify([1, 2])))).toBeNull();
    // An empty description is not a valid invoice.
    expect(decodeDetails(btoa(JSON.stringify(["", "ref"])).replace(/=+$/, ""))).toBeNull();
  });
});
