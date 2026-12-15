"use client";
import { useCallback, useEffect, useState } from "react";
import { Notice, shorten } from "@/components/bits";
import { money } from "@/components/vault";
import {
  connectWallet,
  explain,
  readVaultBalance,
  refundInvoice,
  restoreWallet,
  voidInvoice,
  withdrawFunds,
} from "@/lib/client/chain";
import { ASSETS, assetByContract, txUrl } from "@/lib/config";
import { formatAmount, parseAmount } from "@/lib/money";
import { parseRecipient, refundable, withinLimit } from "@/lib/owner";
import type { InvoiceView } from "@/lib/view";

/** The visitor's Freighter account, if they already allowed this site, and a way to connect. */
function useWallet() {
  const [address, setAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void restoreWallet().then(setAddress);
  }, []);
  const connect = useCallback(async () => {
    setError(null);
    try {
      setAddress(await connectWallet());
    } catch (e) {
      setError(explain(e));
    }
  }, []);
  return { address, error, connect };
}

function ConnectOwner({ what, wallet }: { what: string; wallet: ReturnType<typeof useWallet> }) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      <p className="muted small">Vault owner? Connect Freighter to {what}.</p>
      <div>
        <button className="button button-quiet" onClick={wallet.connect}>Connect Freighter</button>
      </div>
      {wallet.error && <Notice tone="error">{wallet.error}</Notice>}
    </div>
  );
}

function Sent({ hash, children }: { hash: string; children: React.ReactNode }) {
  return (
    <Notice tone="good">
      {children} <a href={txUrl(hash)} target="_blank" rel="noreferrer">View transaction</a>.
    </Notice>
  );
}

/** Cancel and refund controls for one invoice. Shown to everyone, usable only by the owner's wallet. */
export function InvoiceOwnerPanel({
  till,
  owner,
  invoice,
  onChanged,
}: {
  till: string;
  owner: string;
  invoice: InvoiceView;
  onChanged: () => void;
}) {
  const wallet = useWallet();
  const asset = assetByContract(invoice.asset);
  const left = refundable(invoice);
  const lastPayer = invoice.payments[invoice.payments.length - 1]?.from ?? "";

  const [confirmVoid, setConfirmVoid] = useState(false);
  const [to, setTo] = useState(lastPayer);
  const [amount, setAmount] = useState(asset ? formatAmount(left, asset.decimals).replace(/,/g, "") : "");
  const [busy, setBusy] = useState<"void" | "refund" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ hash: string; text: string } | null>(null);

  // The form starts with the last payer and the full amount; refresh both once payments are known.
  useEffect(() => {
    setTo((current) => current || lastPayer);
  }, [lastPayer]);
  useEffect(() => {
    if (asset) setAmount(formatAmount(left, asset.decimals).replace(/,/g, ""));
  }, [left, asset]);

  if (!wallet.address) {
    return (
      <section className="card stack" aria-labelledby="manage">
        <h2 id="manage">Manage this invoice</h2>
        <ConnectOwner what="cancel this invoice or send a refund" wallet={wallet} />
      </section>
    );
  }
  if (wallet.address !== owner) {
    return (
      <section className="card stack" aria-labelledby="manage">
        <h2 id="manage">Manage this invoice</h2>
        <Notice tone="warn">
          You are connected as {shorten(wallet.address)}, which does not own this vault. Its owner is {shorten(owner)}.
        </Notice>
      </section>
    );
  }
  const me = wallet.address;

  async function cancelInvoice() {
    setBusy("void");
    setError(null);
    setDone(null);
    try {
      const { hash } = await voidInvoice({ owner: me, till, id: BigInt(invoice.id) });
      setDone({ hash, text: `Invoice ${invoice.id} is cancelled.` });
      setConfirmVoid(false);
      onChanged();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function sendRefund(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setDone(null);
    let recipient: string;
    let units: bigint;
    try {
      recipient = parseRecipient(to);
      units = parseAmount(amount, asset!.decimals);
      withinLimit(units, left, `what this invoice has received and not yet refunded (${money(left.toString(), invoice.asset)})`);
    } catch (e) {
      setError(explain(e));
      return;
    }
    setBusy("refund");
    try {
      const { hash } = await refundInvoice({ owner: me, till, id: BigInt(invoice.id), to: recipient, amount: units });
      setDone({ hash, text: `Refunded ${money(units.toString(), invoice.asset)}.` });
      onChanged();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card stack" aria-labelledby="manage">
      <h2 id="manage">Manage this invoice</h2>

      {asset && left > 0n && (
        <form className="form-grid" onSubmit={sendRefund} noValidate>
          <p className="wide muted small">
            This invoice has received {money(left.toString(), invoice.asset)} that has not been refunded. The vault
            keeps one balance for every invoice, so the app, not the contract, limits a refund to that amount.
          </p>
          <label className="wide">
            <span>Send the refund to</span>
            <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="G…" autoComplete="off" spellCheck={false} />
          </label>
          <label>
            <span>Amount ({asset.code})</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />
          </label>
          <div className="wide row">
            <button className="button button-primary" disabled={busy !== null}>
              {busy === "refund" ? "Waiting for signature and confirmation…" : "Send refund"}
            </button>
            <span className="muted small">One transaction, signed in Freighter.</span>
          </div>
        </form>
      )}
      {left === 0n && invoice.refunded !== "0" && <p className="muted small">Everything received on this invoice has been refunded.</p>}

      {invoice.voided ? (
        <p className="muted small">This invoice is cancelled. Payers who open its link are told not to pay it.</p>
      ) : confirmVoid ? (
        <div className="stack" style={{ gap: 10 }}>
          <Notice tone="warn">
            Cancelling cannot be undone. Anything already paid stays in the vault until you refund or withdraw it.
          </Notice>
          <div className="row">
            <button className="button button-primary" onClick={cancelInvoice} disabled={busy !== null}>
              {busy === "void" ? "Waiting for signature and confirmation…" : "Yes, cancel invoice"}
            </button>
            <button className="button button-quiet" onClick={() => setConfirmVoid(false)} disabled={busy !== null}>Keep it</button>
          </div>
        </div>
      ) : (
        <div>
          <button className="button button-quiet" onClick={() => setConfirmVoid(true)}>Cancel this invoice</button>
        </div>
      )}

      {error && <Notice tone="error">{error}</Notice>}
      {done && <Sent hash={done.hash}>{done.text}</Sent>}
    </section>
  );
}

/** Vault balances and a withdraw form. Visible to the owner's wallet only. */
export function VaultFundsPanel({ till, owner }: { till: string; owner: string }) {
  const wallet = useWallet();
  const [balances, setBalances] = useState<Record<string, bigint | null>>({});
  const [asset, setAsset] = useState(ASSETS[0]!.contract);
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState(owner);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ hash: string; text: string } | null>(null);

  const isOwner = wallet.address === owner;

  const loadBalances = useCallback(async () => {
    const entries = await Promise.all(
      ASSETS.map(async (a) => {
        try {
          return [a.contract, await readVaultBalance(till, a.contract, owner)] as const;
        } catch {
          return [a.contract, null] as const;
        }
      }),
    );
    setBalances(Object.fromEntries(entries));
  }, [till, owner]);

  useEffect(() => {
    if (isOwner) void loadBalances();
  }, [isOwner, loadBalances]);

  if (!wallet.address) {
    return <ConnectOwner what="see the vault's balance and withdraw" wallet={wallet} />;
  }
  if (!isOwner) return null;

  const chosen = assetByContract(asset)!;
  const available = balances[asset];

  async function withdraw(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setDone(null);
    let recipient: string;
    let units: bigint;
    try {
      recipient = parseRecipient(to);
      units = parseAmount(amount, chosen.decimals);
      if (typeof available === "bigint") withinLimit(units, available, `the vault holds (${formatAmount(available, chosen.decimals)} ${chosen.code})`);
    } catch (e) {
      setError(explain(e));
      return;
    }
    setBusy(true);
    try {
      const { hash } = await withdrawFunds({ owner: wallet.address!, till, asset, to: recipient, amount: units });
      setDone({ hash, text: `Withdrew ${formatAmount(units, chosen.decimals)} ${chosen.code}.` });
      setAmount("");
      void loadBalances();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="funds">
      <h2 id="funds">Funds in this vault</h2>
      <dl className="facts">
        {ASSETS.map((a) => (
          <div key={a.contract} style={{ display: "contents" }}>
            <dt>{a.code}</dt>
            <dd>
              {balances[a.contract] === undefined
                ? "Reading…"
                : balances[a.contract] === null
                  ? "Could not read"
                  : formatAmount(balances[a.contract]!, a.decimals)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="muted small">One balance covers every invoice. Withdraw only what you have not promised to refund.</p>
      <form className="form-grid" onSubmit={withdraw} noValidate>
        <label>
          <span>Asset</span>
          <select value={asset} onChange={(e) => { setAsset(e.target.value); setAmount(""); }}>
            {ASSETS.map((a) => (<option key={a.contract} value={a.contract}>{a.code}</option>))}
          </select>
        </label>
        <label>
          <span>Amount</span>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="25.00" autoComplete="off" />
        </label>
        <label className="wide">
          <span>Send to</span>
          <input value={to} onChange={(e) => setTo(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
        <div className="wide row">
          <button className="button button-primary" disabled={busy}>
            {busy ? "Waiting for signature and confirmation…" : "Withdraw"}
          </button>
          {typeof available === "bigint" && available > 0n && (
            <button type="button" className="button button-quiet" onClick={() => setAmount(formatAmount(available, chosen.decimals).replace(/,/g, ""))}>
              Use the full balance
            </button>
          )}
        </div>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
      {done && <Sent hash={done.hash}>{done.text}</Sent>}
    </section>
  );
}
