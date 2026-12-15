import { describe, expect, it } from "vitest";
import { assertAccepted } from "../lib/client/sendStatus";

describe("assertAccepted", () => {
  it("lets pending and already-known transactions go on to be watched", () => {
    expect(() => assertAccepted("PENDING")).not.toThrow();
    expect(() => assertAccepted("DUPLICATE")).not.toThrow();
  });

  it("says plainly when the network was busy", () => {
    expect(() => assertAccepted("TRY_AGAIN_LATER")).toThrow(/busy.*Nothing was sent/);
  });

  it("rejects errors and anything unexpected", () => {
    expect(() => assertAccepted("ERROR")).toThrow("The network rejected the transaction.");
    expect(() => assertAccepted("WHATEVER")).toThrow(/unexpected answer \(WHATEVER\)/);
  });
});
