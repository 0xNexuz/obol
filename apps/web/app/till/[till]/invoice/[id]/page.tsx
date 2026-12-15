"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useState } from "react";
import { invoiceAddress } from "@obol/core";
import { Signal } from "@/components/art";
import { CopyButton, Notice, StatusBadge, formatDate, shorten } from "@/components/bits";
import { InvoiceOwnerPanel } from "@/components/owner";
import { VaultTop, money, payPath, splitMoney } from "@/components/vault";
import { rememberedDetails } from "@/lib/client/local";
import { useTill } from "@/lib/client/useTill";
import { txUrl } from "@/lib/config";
import type { InvoiceDetails } from "@/lib/details";

export default function InvoicePage({ params }: { params: Promise<{ till: string; id: string }> }) {
  const { till, id } = use(params);
  return (
    <Suspense fallback={null}>
      <Invoice till={till} id={id} />
    </Suspense>
  );
}

function Invoice({ till, id }: { till: string; id: string }) {
  const state = useTill(till, 6_000);
  const justCreated = useSearchParams().get("new") === "1";
  const [details, setDetails] = useState<InvoiceDetails | undefined>();
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setDetails(rememberedDetails(till)[id]);
    setOrigin(window.location.origin);
  }, [till, id]);

  const invoice = state.data?.invoices.find((i) => i.id === id);
  const path = payPath(till, id, details);
  const waiting = invoice && (invoice.status === "unpaid" || invoice.status === "partial");

  return (
    <div className="stack-lg narrow">
      <VaultTop till={till} state={state} trail={[{ label: `Invoice ${id}` }]} />
      {state.data && !invoice && !justCreated && <Notice tone="error">This vault has no invoice number {id}.</Notice>}
      {state.data && !invoice && justCreated && <Notice tone="info">Invoice {id} is confirmed on chain and will appear here in a moment.</Notice>}

      {invoice && (
        <>
          {justCreated && <Notice tone="good">Invoice {id} is on chain. Send the pay link below to your customer.</Notice>}
          <header className="stack" style={{ gap: 10 }}>
            <div className="spread">
              <p className="eyebrow">Invoice {id}</p>
              <StatusBadge status={invoice.status} />
            </div>
            <p className="pay-amount">
              {splitMoney(invoice.amount, invoice.asset).amount}
              <small>{splitMoney(invoice.amount, invoice.asset).code}</small>
            </p>
            {details && (
              <p style={{ fontSize: "1.125rem" }}>
                {details.description}
                {details.reference ? <span className="muted"> · {details.reference}</span> : null}
              </p>
            )}
          </header>

          <section className="card stack" aria-labelledby="share">
            <h2 id="share">Pay link</h2>
            {!details && (
              <p className="muted small">The description was created in another browser, so this link shows the amount and address only.</p>
            )}
            <div className="address-box mono">{origin + path}</div>
            <div className="row">
              <CopyButton value={origin + path} label="Copy pay link" />
              <Link className="button button-ghost" href={path}>Open pay page</Link>
            </div>
            {waiting && (
              <p className="watch"><Signal /> Watching for payment. This page updates on its own.</p>
            )}
          </section>

          <section className="card stack" aria-labelledby="payments">
            <h2 id="payments">Payments</h2>
            {invoice.payments.length === 0 ? (
              <p className="muted">Nothing received yet.</p>
            ) : (
              <div className="list">
                {invoice.payments.map((p) => (
                  <div className="spread" key={p.txHash + p.ledger}>
                    <span>
                      <strong>{money(p.amount, p.asset)}</strong> from <span className="mono">{shorten(p.from)}</span>
                      <span className="muted small"> · {formatDate(p.closedAt)}{p.closedAt > invoice.expiresAt ? " · late" : ""}</span>
                    </span>
                    <a href={txUrl(p.txHash)} target="_blank" rel="noreferrer">Transaction</a>
                  </div>
                ))}
              </div>
            )}
            {invoice.wrongAsset.map((p) => (
              <Notice tone="warn" key={p.txHash}>
                {money(p.amount, p.asset)} arrived for this invoice in the wrong asset, so it does not count.{" "}
                <a href={txUrl(p.txHash)} target="_blank" rel="noreferrer">Transaction</a>
              </Notice>
            ))}
          </section>

          {state.data && (
            <InvoiceOwnerPanel till={till} owner={state.data.owner} invoice={invoice} onChanged={state.refresh} />
          )}

          <dl className="facts">
            <dt>Due by</dt><dd>{formatDate(invoice.expiresAt)}</dd>
            <dt>Still owed</dt><dd>{money(invoice.outstanding, invoice.asset)}</dd>
            {invoice.excess !== "0" && (<><dt>Overpaid by</dt><dd>{money(invoice.excess, invoice.asset)}</dd></>)}
            {invoice.refunded !== "0" && (<><dt>Refunded</dt><dd>{money(invoice.refunded, invoice.asset)}</dd></>)}
            <dt>Pay address</dt><dd className="mono">{shorten(invoiceAddress(till, BigInt(id)), 8)}</dd>
            <dt>Details fingerprint</dt><dd className="mono">{invoice.detailsHash.slice(0, 16)}…</dd>
          </dl>
          <div><Link className="go" href={`/till/${till}`} style={{ textDecoration: "none" }}>Back to all invoices</Link></div>
        </>
      )}
    </div>
  );
}
