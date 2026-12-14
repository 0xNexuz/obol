"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { StrKey } from "@stellar/stellar-sdk";
import { CopyButton, Notice, shorten } from "@/components/bits";
import { connectWallet, deployTill, explain, restoreWallet } from "@/lib/client/chain";
import { rememberTill, rememberedTills } from "@/lib/client/local";
import { DEMO_TILL } from "@/lib/config";

export default function Home() {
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

  async function connect() {
    setBusy("connect");
    setError(null);
    try {
      setWallet(await connectWallet());
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function createVault() {
    if (!wallet) return;
    setBusy("deploy");
    setError(null);
    try {
      const { till } = await deployTill(wallet);
      rememberTill(wallet, till);
      router.push(`/till/${till}`);
    } catch (e) {
      setError(explain(e));
      setBusy(null);
    }
  }

  const lookupValid = StrKey.isValidContract(lookup.trim());

  return (
    <div className="stack-lg">
      <section className="hero">
        <h1>
          Every invoice gets <em>its own address</em>.
        </h1>
        <p>
          Obol is checkout for Stellar without memos. Each invoice is paid at a unique W address on your own
          vault contract, so a payment can never arrive without saying what it was for.
        </p>
        <div className="row">
          {wallet ? (
            <button className="button button-primary" onClick={createVault} disabled={busy !== null}>
              {busy === "deploy" ? "Creating vault…" : "Create a vault"}
            </button>
          ) : (
            <button className="button button-primary" onClick={connect} disabled={busy !== null}>
              {busy === "connect" ? "Connecting…" : "Connect Freighter"}
            </button>
          )}
          <Link className="button button-ghost" href={`/till/${DEMO_TILL}`}>
            See a live vault
          </Link>
        </div>
        {wallet && (
          <p className="muted" style={{ fontSize: "0.9375rem" }}>
            Connected as <span className="mono">{shorten(wallet)}</span>. Creating a vault is one testnet
            transaction that you sign in Freighter.
          </p>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </section>

      {tills.length > 0 && (
        <section className="card stack" aria-labelledby="yours">
          <h2 id="yours">Your vaults in this browser</h2>
          {tills.map((till) => (
            <div className="spread" key={till}>
              <Link className="mono" href={`/till/${till}`}>
                {till}
              </Link>
              <CopyButton value={till} />
            </div>
          ))}
        </section>
      )}

      <ul className="points">
        <li>
          <strong>No memo to forget</strong>
          The invoice number travels inside the address, and the token contract records it in the payment
          event.
        </li>
        <li>
          <strong>Your contract holds the money</strong>
          Funds land in a vault only your key can withdraw from. Obol never has custody.
        </li>
        <li>
          <strong>Anyone can check it</strong>
          Invoice terms are on chain. One command re-derives who paid what from public data.
        </li>
      </ul>

      <section className="card stack" aria-labelledby="open">
        <h2 id="open">Open a vault by address</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (lookupValid) router.push(`/till/${lookup.trim()}`);
          }}
        >
          <label style={{ flex: "1 1 320px" }}>
            <span>Vault contract address</span>
            <input
              className="mono"
              value={lookup}
              onChange={(e) => setLookup(e.target.value)}
              placeholder="C…"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button className="button button-ghost" disabled={!lookupValid} style={{ alignSelf: "end" }}>
            Open
          </button>
        </form>
      </section>
    </div>
  );
}
