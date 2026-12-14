"use client";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { Notice, shorten } from "@/components/bits";
import { VaultTop } from "@/components/vault";
import { connectWallet, createInvoice, explain, restoreWallet } from "@/lib/client/chain";
import { rememberDetails } from "@/lib/client/local";
import { useTill } from "@/lib/client/useTill";
import { ASSETS } from "@/lib/config";
import { hashDetails, normalizeDetails, type InvoiceDetails } from "@/lib/details";
import { parseAmount } from "@/lib/money";

const DUE_OPTIONS = [
  { label: "1 hour", seconds: 3_600 },
  { label: "1 day", seconds: 86_400 },
  { label: "7 days", seconds: 604_800 },
  { label: "30 days", seconds: 2_592_000 },
];

export default function NewInvoice({ params }: { params: Promise<{ till: string }> }) {
  const { till } = use(params);
  const router = useRouter();
  const state = useTill(till, 60_000);
  const owner = state.data?.owner;
  const [wallet, setWallet] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [asset, setAsset] = useState(ASSETS[0]!.contract);
  const [description, setDescription] = useState("");
  const [reference, setReference] = useState("");
  const [due, setDue] = useState(DUE_OPTIONS[2]!.seconds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void restoreWallet().then(setWallet);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    let details: InvoiceDetails;
    let units: bigint;
    try {
      units = parseAmount(amount, ASSETS.find((a) => a.contract === asset)!.decimals);
      details = normalizeDetails({ description, reference });
    } catch (e) {
      setError(explain(e));
      return;
    }
    setBusy(true);
    try {
      const { id } = await createInvoice({
        owner: wallet!,
        till,
        asset,
        amount: units,
        expiresAt: Math.floor(Date.now() / 1000) + due,
        detailsHash: await hashDetails(details),
      });
      rememberDetails(till, id.toString(), details);
      router.push(`/till/${till}/invoice/${id}?new=1`);
    } catch (e) {
      setError(explain(e));
      setBusy(false);
    }
  }

  const isOwner = Boolean(owner && wallet && owner === wallet);

  return (
    <div className="stack-lg narrow">
      <VaultTop till={till} state={state} trail={[{ label: "New invoice" }]} />
      <header className="stack" style={{ gap: 8 }}>
        <p className="eyebrow">New invoice</p>
        <h1 style={{ fontSize: "clamp(1.75rem, 4.4vw, 2.75rem)" }}>What are you charging for?</h1>
      </header>

      {owner && !wallet && (
        <section className="card stack">
          <p>Only the vault owner can create invoices. Connect the owner&apos;s wallet to continue.</p>
          <div>
            <button className="button button-primary" onClick={async () => { setError(null); try { setWallet(await connectWallet()); } catch (e) { setError(explain(e)); } }}>
              Connect Freighter
            </button>
          </div>
        </section>
      )}
      {owner && wallet && !isOwner && (
        <Notice tone="warn">
          You are connected as {shorten(wallet)}, which does not own this vault. Its owner is {shorten(owner)}.
        </Notice>
      )}

      {isOwner && (
        <form className="card form-grid" onSubmit={submit} noValidate>
          <label>
            <span>Amount</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="25.00" required autoComplete="off" autoFocus />
          </label>
          <label>
            <span>Asset</span>
            <select value={asset} onChange={(e) => setAsset(e.target.value)}>
              {ASSETS.map((a) => (<option key={a.contract} value={a.contract}>{a.code}</option>))}
            </select>
          </label>
          <label className="wide">
            <span>Description</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Logo design, two rounds" maxLength={140} required />
            <span className="hint">Shown to the payer. Only its fingerprint is stored on chain.</span>
          </label>
          <label>
            <span>Your reference (optional)</span>
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="INV-014" maxLength={40} />
          </label>
          <label>
            <span>Due in</span>
            <select value={due} onChange={(e) => setDue(Number(e.target.value))}>
              {DUE_OPTIONS.map((o) => (<option key={o.seconds} value={o.seconds}>{o.label}</option>))}
            </select>
          </label>
          <div className="wide row">
            <button className="button button-primary" disabled={busy}>
              {busy ? "Waiting for signature and confirmation…" : "Create invoice"}
            </button>
            <span className="muted small">One transaction, signed in Freighter.</span>
          </div>
        </form>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
