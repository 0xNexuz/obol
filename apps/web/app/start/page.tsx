"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { StrKey } from "@stellar/stellar-sdk";
import { Notice, shorten } from "@/components/bits";
import { connectWallet, deployTill, explain, restoreWallet } from "@/lib/client/chain";
import { rememberTill, rememberedTills } from "@/lib/client/local";

export default function Start() {
  const router = useRouter();
  const [wallet, setWallet] = useState<string | null>(null);
  const [tills, setTills] = useState<string[]>([]);
  const [busy, setBusy] = useState<"connect" | "deploy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lookup, setLookup] = useState("");

  useEffect(() => {
    void restoreWallet().then(setWallet);
  }, []);
  useEffect(() => {
    setTills(wallet ? rememberedTills(wallet) : []);
  }, [wallet]);

  async function run(kind: "connect" | "deploy", action: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  const lookupValid = StrKey.isValidContract(lookup.trim());

  return (
    <div className="stack-lg narrow">
      <header className="stack">
        <p className="eyebrow">Start</p>
        <h1 style={{ fontSize: "clamp(2rem, 5vw, 3rem)" }}>Open a vault.</h1>
        <p className="muted">A vault is a small contract that receives your payments. Only your wallet can withdraw from it.</p>
      </header>

      <section className="card stack" aria-labelledby="s1">
        <p className="eyebrow">Step 1</p>
        <h2 id="s1">Connect your wallet</h2>
        {wallet ? (
          <Notice tone="good">Connected as <span className="mono">{shorten(wallet)}</span>.</Notice>
        ) : (
          <>
            <p className="muted">You need the Freighter extension, version 5.52 or later, set to Testnet with a funded testnet account.</p>
            <div>
              <button className="button button-primary" disabled={busy !== null} onClick={() => run("connect", async () => setWallet(await connectWallet()))}>
                {busy === "connect" ? "Connecting…" : "Connect Freighter"}
              </button>
            </div>
          </>
        )}
      </section>

      <section className="card stack" aria-labelledby="s2" style={wallet ? undefined : { opacity: 0.6 }}>
        <p className="eyebrow">Step 2</p>
        <h2 id="s2">Create or reopen a vault</h2>
        {tills.length > 0 && (
          <div className="list">
            {tills.map((till) => (
              <Link key={till} href={`/till/${till}`} className="spread" style={{ textDecoration: "none", color: "inherit" }}>
                <span className="mono">{shorten(till, 10)}</span>
                <span className="go">Open</span>
              </Link>
            ))}
          </div>
        )}
        <div>
          <button
            className={tills.length > 0 ? "button button-ghost" : "button button-primary"}
            disabled={!wallet || busy !== null}
            onClick={() =>
              run("deploy", async () => {
                const { till } = await deployTill(wallet!);
                rememberTill(wallet!, till);
                router.push(`/till/${till}`);
              })
            }
          >
            {busy === "deploy" ? "Creating vault…" : tills.length > 0 ? "Create another vault" : "Create a vault"}
          </button>
        </div>
        <p className="muted small">One testnet transaction, signed in Freighter. Vaults you create are remembered in this browser.</p>
      </section>

      {error && <Notice tone="error">{error}</Notice>}

      <section className="stack" aria-labelledby="open">
        <h2 id="open" style={{ fontSize: "1.0625rem" }}>Already have a vault address?</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (lookupValid) router.push(`/till/${lookup.trim()}`);
          }}
        >
          <label style={{ flex: "1 1 300px" }}>
            <span className="skip">Vault contract address</span>
            <input className="mono" value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="C…" autoComplete="off" spellCheck={false} aria-label="Vault contract address" />
          </label>
          <button className="button button-ghost" disabled={!lookupValid}>Open</button>
        </form>
      </section>
    </div>
  );
}
