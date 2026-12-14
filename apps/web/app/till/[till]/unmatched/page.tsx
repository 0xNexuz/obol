"use client";
import Link from "next/link";
import { use } from "react";
import { formatDate, shorten } from "@/components/bits";
import { VaultTop, money } from "@/components/vault";
import { useTill } from "@/lib/client/useTill";
import { txUrl } from "@/lib/config";

export default function Unmatched({ params }: { params: Promise<{ till: string }> }) {
  const { till } = use(params);
  const state = useTill(till, 15_000);
  const unmatched = state.data?.unmatched;
  return (
    <div className="stack-lg narrow">
      <VaultTop till={till} state={state} trail={[{ label: "Unmatched payments" }]} />
      <header className="stack" style={{ gap: 8 }}>
        <p className="eyebrow">Unmatched payments</p>
        <h1 style={{ fontSize: "clamp(1.75rem, 4.4vw, 2.75rem)" }}>Money with no invoice.</h1>
        <p className="muted">
          These payments reached the vault without a valid invoice number: sent to the plain C address, or to a
          number that was never issued. The funds are in the vault, and the owner decides what they were for.
        </p>
      </header>
      {unmatched && (
        <section className="card">
          {unmatched.length === 0 ? (
            <p className="muted">None. Every payment so far named a real invoice.</p>
          ) : (
            <div className="list">
              {unmatched.map((t) => (
                <div className="spread" key={t.txHash + t.ledger}>
                  <span>
                    <strong>{money(t.amount, t.asset)}</strong> from <span className="mono">{shorten(t.from)}</span>
                    <span className="muted small"> · {formatDate(t.closedAt)} · {t.muxedId === null ? "no invoice number" : `number ${t.muxedId} was never issued`}</span>
                  </span>
                  <a href={txUrl(t.txHash)} target="_blank" rel="noreferrer">Transaction</a>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      <div><Link className="go" href={`/till/${till}`} style={{ textDecoration: "none" }}>Back to all invoices</Link></div>
    </div>
  );
}
