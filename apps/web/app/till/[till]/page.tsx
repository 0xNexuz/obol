"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { EmptyArt } from "@/components/art";
import { CopyButton, StatusBadge, formatDate, shorten } from "@/components/bits";
import { VaultFundsPanel } from "@/components/owner";
import { StorageNote, VaultTop, splitMoney } from "@/components/vault";
import { restoreWallet } from "@/lib/client/chain";
import { rememberedDetails } from "@/lib/client/local";
import { useTill } from "@/lib/client/useTill";
import { contractUrl } from "@/lib/config";
import type { InvoiceDetails } from "@/lib/details";

export default function VaultPage({ params }: { params: Promise<{ till: string }> }) {
  const { till } = use(params);
  const state = useTill(till, 10_000);
  const { data } = state;
  const [wallet, setWallet] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, InvoiceDetails>>({});

  useEffect(() => {
    void restoreWallet().then(setWallet);
    setDetails(rememberedDetails(till));
  }, [till]);

  const isOwner = Boolean(data && wallet && data.owner === wallet);
  const count = (...s: string[]) => data?.invoices.filter((i) => s.includes(i.status)).length ?? 0;

  return (
    <div className="stack-lg">
      <VaultTop till={till} state={state} />

      {data && (
        <>
          <header className="spread" style={{ alignItems: "end" }}>
            <div className="stack" style={{ gap: 8 }}>
              <p className="eyebrow">Vault{isOwner ? " · yours" : ""}</p>
              <h1 style={{ fontSize: "clamp(1.75rem, 4.4vw, 2.75rem)" }}>{data.invoices.length === 1 ? "1 invoice" : `${data.invoices.length} invoices`}</h1>
              <p className="muted small">
                Owner <span className="mono">{shorten(data.owner)}</span> ·{" "}
                <a href={contractUrl(till)} target="_blank" rel="noreferrer">View contract</a>
              </p>
            </div>
            <div className="row">
              <CopyButton value={till} label="Copy vault address" />
              <Link className="button button-primary" href={`/till/${till}/new`}>New invoice</Link>
            </div>
          </header>

          <section className="stats" aria-label="Summary">
            <div className="stat s-good"><b>{count("paid", "overpaid", "paid_late")}</b><span className="muted">Paid</span></div>
            <div className="stat s-wait"><b>{count("unpaid", "partial")}</b><span className="muted">Waiting</span></div>
            <div className="stat s-warn"><b>{count("expired", "voided")}</b><span className="muted">Expired or voided</span></div>
            <Link className="stat" href={`/till/${till}/unmatched`} style={{ textDecoration: "none", color: "inherit" }}>
              <b>{data.unmatched.length}</b><span className="go">Unmatched payments</span>
            </Link>
          </section>

          <VaultFundsPanel till={till} owner={data.owner} />

          {data.invoices.length === 0 ? (
            <div className="card card-flat empty stack">
              <EmptyArt />
              <p>No invoices yet.</p>
              <div><Link className="button button-primary" href={`/till/${till}/new`}>Create the first one</Link></div>
            </div>
          ) : (
            <section className="gallery" aria-label="Invoices">
              {[...data.invoices].reverse().map((invoice) => {
                const m = splitMoney(invoice.amount, invoice.asset);
                return (
                  <Link key={invoice.id} className={`card card-link inv-${invoice.status}`} href={`/till/${till}/invoice/${invoice.id}`}>
                    <div className="inv-top" />
                    <div className="spread">
                      <span className="muted small">No. {invoice.id}</span>
                      <StatusBadge status={invoice.status} />
                    </div>
                    <p className="inv-amount">{m.amount}<small>{m.code}</small></p>
                    <p>{details[invoice.id]?.description ?? <span className="muted">Description not saved in this browser</span>}</p>
                    <p className="muted small">Due {formatDate(invoice.expiresAt)}</p>
                    <span className="go">Open</span>
                  </Link>
                );
              })}
            </section>
          )}
          <StorageNote state={state} />
        </>
      )}
    </div>
  );
}
