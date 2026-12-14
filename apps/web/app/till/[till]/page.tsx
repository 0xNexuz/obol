"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { CopyButton, Notice, StatusBadge, formatDate, shorten } from "@/components/bits";
import { connectWallet, createInvoice, explain, restoreWallet } from "@/lib/client/chain";
import { rememberDetails, rememberedDetails } from "@/lib/client/local";
import { useTill } from "@/lib/client/useTill";
import { ASSETS, assetByContract, contractUrl, txUrl } from "@/lib/config";
import { encodeDetails, hashDetails, normalizeDetails, type InvoiceDetails } from "@/lib/details";
import { formatAmount, parseAmount } from "@/lib/money";
import type { InvoiceView, TransferView } from "@/lib/view";

const DUE_OPTIONS = [
  { label: "1 hour", seconds: 3_600 },
  { label: "1 day", seconds: 86_400 },
  { label: "7 days", seconds: 604_800 },
  { label: "30 days", seconds: 2_592_000 },
];

function payPath(till: string, id: string, details?: InvoiceDetails): string {
  const base = `/pay/${till}/${id}`;
  return details ? `${base}?d=${encodeDetails(details)}` : base;
}

function money(units: string, assetContract: string): string {
  const asset = assetByContract(assetContract);
  return asset ? `${formatAmount(BigInt(units), asset.decimals)} ${asset.code}` : `${units} units`;
}

export default function TillPage({ params }: { params: Promise<{ till: string }> }) {
  const { till } = use(params);
  const { data, error, loading, refresh } = useTill(till, 10_000);
  const [wallet, setWallet] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, InvoiceDetails>>({});
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    void restoreWallet().then(setWallet);
    setDetails(rememberedDetails(till));
    setOrigin(window.location.origin);
  }, [till]);

  const isOwner = Boolean(data && wallet && data.owner === wallet);

  return (
    <div className="stack-lg">
      <section className="stack">
        <p className="muted">Vault</p>
        <div className="spread">
          <h2 className="mono" style={{ fontSize: "1rem" }}>
            {till}
          </h2>
          <div className="row">
            <CopyButton value={till} label="Copy address" />
            <a className="button button-quiet" href={contractUrl(till)} target="_blank" rel="noreferrer">
              View on explorer
            </a>
          </div>
        </div>
        {data && (
          <p className="muted" style={{ fontSize: "0.9375rem" }}>
            Owner <span className="mono">{shorten(data.owner)}</span>
            {isOwner ? " (you)" : ""}. Payment history covers ledgers {data.historyFrom.toLocaleString()} to{" "}
            {data.latestLedger.toLocaleString()}.
          </p>
        )}
        {loading && !data && <Notice tone="info">Reading the vault from the chain. The first load can take up to a minute.</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        {data?.storage === "memory" && (
          <Notice tone="warn">
            This server has no database configured, so payment history is kept in memory only. Payments
            older than the network&apos;s event window (about a week on testnet) will stop appearing.
          </Notice>
        )}
        {data?.backfilling && (
          <Notice tone="info">
            Recent payments are shown. Older history is still loading and will fill in over the next few
            seconds.
          </Notice>
        )}
        {data?.historyGap && (
          <Notice tone="warn">
            Some ledgers were dropped by the network before this server read them. A payment made in that
            gap would be missing here; check the explorer if a status looks wrong.
          </Notice>
        )}
      </section>

      {data && (
        <CreateInvoice
          till={till}
          owner={data.owner}
          wallet={wallet}
          isOwner={isOwner}
          origin={origin}
          onConnect={setWallet}
          onCreated={(id, d) => {
            rememberDetails(till, id, d);
            setDetails(rememberedDetails(till));
            refresh();
          }}
        />
      )}

      {data && (
        <section className="stack" aria-labelledby="invoices">
          <h2 id="invoices">Invoices</h2>
          {data.invoices.length === 0 ? (
            <div className="card empty">No invoices yet. The vault owner can create the first one above.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">No.</th>
                    <th scope="col">For</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="num">Amount</th>
                    <th scope="col" className="num">Received</th>
                    <th scope="col">Due</th>
                    <th scope="col"><span className="skip">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.invoices].reverse().map((invoice) => (
                    <InvoiceRow key={invoice.id} till={till} invoice={invoice} details={details[invoice.id]} origin={origin} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {data && data.unmatched.length > 0 && (
        <section className="stack" aria-labelledby="unmatched">
          <h2 id="unmatched">Money that matches no invoice</h2>
          <p className="muted">
            These payments reached the vault without a valid invoice number. The funds are in the vault; the
            owner decides what they were for.
          </p>
          <div className="card stack">
            {data.unmatched.map((t: TransferView) => (
              <div className="spread" key={t.txHash + t.ledger}>
                <span>
                  {money(t.amount, t.asset)} from <span className="mono">{shorten(t.from)}</span>{" "}
                  <span className="muted">({t.muxedId === null ? "no invoice number" : `number ${t.muxedId} was never issued`})</span>
                </span>
                <a href={txUrl(t.txHash)} target="_blank" rel="noreferrer">Transaction</a>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function InvoiceRow({ till, invoice, details, origin }: { till: string; invoice: InvoiceView; details?: InvoiceDetails; origin: string }) {
  const received = (BigInt(invoice.receivedOnTime) + BigInt(invoice.receivedLate)).toString();
  const path = payPath(till, invoice.id, details);
  return (
    <tr>
      <td>{invoice.id}</td>
      <td>{details ? details.description : <span className="muted">Not saved in this browser</span>}</td>
      <td><StatusBadge status={invoice.status} /></td>
      <td className="num">{money(invoice.amount, invoice.asset)}</td>
      <td className="num">{money(received, invoice.asset)}</td>
      <td>{formatDate(invoice.expiresAt)}</td>
      <td>
        <div className="row" style={{ flexWrap: "nowrap", justifyContent: "flex-end" }}>
          <Link className="button button-quiet" href={path}>Open</Link>
          <CopyButton value={origin + path} label="Copy link" />
        </div>
      </td>
    </tr>
  );
}

function CreateInvoice(props: {
  till: string;
  owner: string;
  wallet: string | null;
  isOwner: boolean;
  origin: string;
  onConnect: (address: string) => void;
  onCreated: (id: string, details: InvoiceDetails) => void;
}) {
  const [amount, setAmount] = useState("");
  const [asset, setAsset] = useState(ASSETS[0]!.contract);
  const [description, setDescription] = useState("");
  const [reference, setReference] = useState("");
  const [due, setDue] = useState(DUE_OPTIONS[2]!.seconds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; path: string } | null>(null);

  if (!props.wallet) {
    return (
      <section className="card stack">
        <h2>Create an invoice</h2>
        <p className="muted">Only the vault owner can create invoices. Connect the owner&apos;s wallet to continue.</p>
        <div>
          <button
            className="button button-primary"
            onClick={async () => {
              setError(null);
              try {
                props.onConnect(await connectWallet());
              } catch (e) {
                setError(explain(e));
              }
            }}
          >
            Connect Freighter
          </button>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
      </section>
    );
  }
  if (!props.isOwner) {
    return (
      <section className="card stack">
        <h2>Create an invoice</h2>
        <Notice tone="info">
          You are connected as {shorten(props.wallet)}, which does not own this vault. You can view it and pay
          its invoices, and the owner ({shorten(props.owner)}) can create new ones.
        </Notice>
      </section>
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setCreated(null);
    let details: InvoiceDetails;
    let units: bigint;
    try {
      details = normalizeDetails({ description, reference });
      units = parseAmount(amount, ASSETS.find((a) => a.contract === asset)!.decimals);
    } catch (e) {
      setError(explain(e));
      return;
    }
    setBusy(true);
    try {
      const { id } = await createInvoice({
        owner: props.wallet!,
        till: props.till,
        asset,
        amount: units,
        expiresAt: Math.floor(Date.now() / 1000) + due,
        detailsHash: await hashDetails(details),
      });
      props.onCreated(id.toString(), details);
      setCreated({ id: id.toString(), path: payPath(props.till, id.toString(), details) });
      setAmount("");
      setDescription("");
      setReference("");
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="create">
      <h2 id="create">Create an invoice</h2>
      <form className="form-grid" onSubmit={submit} noValidate>
        <label>
          <span>Amount</span>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="25.00" required autoComplete="off" />
        </label>
        <label>
          <span>Asset</span>
          <select value={asset} onChange={(e) => setAsset(e.target.value)}>
            {ASSETS.map((a) => (
              <option key={a.contract} value={a.contract}>{a.code}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Due in</span>
          <select value={due} onChange={(e) => setDue(Number(e.target.value))}>
            {DUE_OPTIONS.map((o) => (
              <option key={o.seconds} value={o.seconds}>{o.label}</option>
            ))}
          </select>
        </label>
        <label className="wide">
          <span>What is it for?</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Logo design, two rounds" maxLength={140} required />
          <span className="hint">Shown to the payer. Only its fingerprint is stored on chain.</span>
        </label>
        <label>
          <span>Your reference (optional)</span>
          <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="INV-014" maxLength={40} />
        </label>
        <div className="wide row">
          <button className="button button-primary" disabled={busy}>
            {busy ? "Waiting for signature and confirmation…" : "Create invoice"}
          </button>
          <span className="muted" style={{ fontSize: "0.875rem" }}>One transaction, signed in Freighter.</span>
        </div>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
      {created && (
        <Notice tone="good">
          Invoice {created.id} is on chain.{" "}
          <Link href={created.path}>Open its pay page</Link> or copy the link to send to your customer.{" "}
          <CopyButton value={props.origin + created.path} label="Copy pay link" />
        </Notice>
      )}
    </section>
  );
}
