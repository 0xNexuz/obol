"use client";
import Link from "next/link";
import { CopyButton, Notice, shorten } from "@/components/bits";
import type { TillState } from "@/lib/client/useTill";
import { assetByContract } from "@/lib/config";
import { encodeDetails, type InvoiceDetails } from "@/lib/details";
import { formatAmount } from "@/lib/money";

export function payPath(till: string, id: string, details?: InvoiceDetails): string {
  const base = `/pay/${till}/${id}`;
  return details ? `${base}?d=${encodeDetails(details)}` : base;
}

export function splitMoney(units: string, assetContract: string): { amount: string; code: string } {
  const asset = assetByContract(assetContract);
  return asset
    ? { amount: formatAmount(BigInt(units), asset.decimals), code: asset.code }
    : { amount: units, code: "units" };
}

export function money(units: string, assetContract: string): string {
  const { amount, code } = splitMoney(units, assetContract);
  return `${amount} ${code}`;
}

/** Breadcrumb trail plus the loading, error and history notices every vault page shares. */
export function VaultTop({ till, state, trail = [] }: { till: string; state: TillState; trail?: { label: string; href?: string }[] }) {
  const { data, error, loading } = state;
  return (
    <div className="stack">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/start">Vaults</Link>
        <span aria-hidden="true">/</span>
        {trail.length === 0 ? (
          <span className="mono">{shorten(till)}</span>
        ) : (
          <Link className="mono" href={`/till/${till}`}>{shorten(till)}</Link>
        )}
        {trail.map((t) => (
          <span key={t.label} className="row" style={{ gap: 6 }}>
            <span aria-hidden="true">/</span>
            {t.href ? <Link href={t.href}>{t.label}</Link> : <span>{t.label}</span>}
          </span>
        ))}
      </nav>
      {loading && !data && <Notice tone="info">Reading the vault from the chain…</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {data?.backfilling && (
        <Notice tone="info">Recent payments are shown. Older history is still loading and fills in over the next few seconds.</Notice>
      )}
      {data?.historyGap && (
        <Notice tone="warn">
          Some ledgers were dropped by the network before this server read them. A payment made in that gap
          would be missing here; check the explorer if a status looks wrong.
        </Notice>
      )}
    </div>
  );
}

export function StorageNote({ state }: { state: TillState }) {
  if (state.data?.storage !== "memory") return null;
  return (
    <p className="muted small">
      This server has no database, so payment history is held in memory and payments older than about a week
      stop appearing.
    </p>
  );
}

export { CopyButton };
