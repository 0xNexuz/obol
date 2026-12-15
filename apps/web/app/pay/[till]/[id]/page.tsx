"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import { Suspense, use, useEffect, useMemo, useState } from "react";
import { invoiceAddress } from "@obol/core";
import { StrKey } from "@stellar/stellar-sdk";
import { Signal } from "@/components/art";
import { CopyButton, Notice, StatusBadge, formatDate, shorten } from "@/components/bits";
import { connectWallet, explain, payInvoice } from "@/lib/client/chain";
import { useTill } from "@/lib/client/useTill";
import { assetByContract, txUrl } from "@/lib/config";
import { decodeDetails, hashDetails } from "@/lib/details";
import { formatAmount } from "@/lib/money";

export default function PayPage({ params }: { params: Promise<{ till: string; id: string }> }) {
  const { till, id } = use(params);
  if (!StrKey.isValidContract(till) || !/^[1-9]\d{0,19}$/.test(id)) {
    return (
      <div className="pay">
        <Notice tone="error">This pay link is not valid. Ask the sender for a new one.</Notice>
      </div>
    );
  }
  return (
    <Suspense fallback={<div className="pay"><Notice tone="info">Loading invoice…</Notice></div>}>
      <Pay till={till} id={id} />
    </Suspense>
  );
}

function Pay({ till, id }: { till: string; id: string }) {
  const { data, error, loading, refresh } = useTill(till, 5_000);
  const linkParam = useSearchParams().get("d");
  const shown = useMemo(() => decodeDetails(linkParam), [linkParam]);

  const address = useMemo(() => invoiceAddress(till, BigInt(id)), [till, id]);
  const invoice = data?.invoices.find((i) => i.id === id);
  const asset = invoice ? assetByContract(invoice.asset) : undefined;

  const [qr, setQr] = useState<string | null>(null);
  const [detailsMatch, setDetailsMatch] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [sentHash, setSentHash] = useState<string | null>(null);

  useEffect(() => {
    void QRCode.toDataURL(address, { margin: 1, width: 480, errorCorrectionLevel: "M" }).then(setQr, () => setQr(null));
  }, [address]);

  useEffect(() => {
    if (!shown || !invoice) return setDetailsMatch(null);
    void hashDetails(shown).then((hash) => setDetailsMatch(hash === invoice.detailsHash));
  }, [shown, invoice]);

  if (loading && !data) {
    return <div className="pay"><Notice tone="info">Reading the invoice from the chain. This can take up to a minute the first time.</Notice></div>;
  }
  if (error && !data) {
    // The server could not read the chain, but the address only depends on the link, so the payer can still pay.
    return (
      <div className="pay">
        <p className="eyebrow">Invoice {id}</p>
        <Notice tone="warn">
          {error} The amount and status could not be loaded, so check the amount on your invoice before sending.
        </Notice>
        <div className="card stack">
          <p>Send the invoice amount to this address. No memo is needed.</p>
          {qr && (
            <div className="qr">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt={`QR code for the payment address ${address}`} width={240} height={240} />
            </div>
          )}
          <div className="address-box stack">
            <span className="mono">{address}</span>
            <div><CopyButton value={address} label="Copy address" /></div>
          </div>
          <div><button className="button button-quiet" onClick={refresh}>Try loading the invoice again</button></div>
        </div>
      </div>
    );
  }
  if (!invoice) {
    return <div className="pay"><Notice tone="error">This vault has no invoice number {id}.</Notice></div>;
  }

  const due = BigInt(invoice.amount);
  const outstanding = BigInt(invoice.outstanding);
  const amountText = asset ? formatAmount(due, asset.decimals) : invoice.amount;
  const outstandingText = asset ? formatAmount(outstanding, asset.decimals) : invoice.outstanding;
  const settled = invoice.status === "paid" || invoice.status === "overpaid" || invoice.status === "paid_late";
  const closed = invoice.status === "voided" || invoice.status === "expired";
  const lastPayment = invoice.payments[invoice.payments.length - 1];

  async function payWithFreighter() {
    setBusy(true);
    setPayError(null);
    try {
      const payer = await connectWallet();
      const { hash } = await payInvoice({ payer, till, invoiceId: BigInt(id), asset: invoice!.asset, amount: outstanding });
      setSentHash(hash);
      refresh();
    } catch (e) {
      setPayError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pay">
      <div className="spread">
        <p className="eyebrow">Invoice {id}</p>
        <StatusBadge status={invoice.status} />
      </div>

      <div className="stack">
        <p className="pay-amount">
          {amountText}
          <small>{asset?.code ?? "units"}</small>
        </p>
        {shown && detailsMatch !== false && (
          <p style={{ fontSize: "1.125rem" }}>
            {shown.description}
            {shown.reference ? <span className="muted"> · {shown.reference}</span> : null}
          </p>
        )}
        {shown && detailsMatch === true && (
          <p className="muted" style={{ fontSize: "0.875rem" }}>The description matches the fingerprint stored on chain.</p>
        )}
        {shown && detailsMatch === false && (
          <Notice tone="warn">
            The description in this link does not match the fingerprint stored on chain, so it is not shown.
            The amount and address below come from the chain and are correct.
          </Notice>
        )}
      </div>

      {settled ? (
        <div className="card stack" style={{ textAlign: "center" }}>
          <div className="paid-mark" aria-hidden="true">
            <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </div>
          <h2>{invoice.status === "paid_late" ? "Paid, after the due date" : "Paid"}</h2>
          <p className="muted">The vault received this payment and matched it to invoice {id}.</p>
          {invoice.status === "overpaid" && asset && (
            <Notice tone="warn">{formatAmount(BigInt(invoice.excess), asset.decimals)} {asset.code} more than the amount due was sent. Contact the merchant about a refund.</Notice>
          )}
          {lastPayment && <a href={txUrl(lastPayment.txHash)} target="_blank" rel="noreferrer">View the payment on the explorer</a>}
        </div>
      ) : closed ? (
        <Notice tone="error">
          {invoice.status === "voided" ? "The merchant cancelled this invoice. Do not pay it." : `This invoice expired on ${formatDate(invoice.expiresAt)}. Ask the merchant for a new one before paying.`}
        </Notice>
      ) : (
        <div className="card stack">
          {invoice.status === "partial" && asset && (
            <Notice tone="warn">Part paid. {outstandingText} {asset.code} is still due.</Notice>
          )}
          <p>
            Send <strong>{outstandingText} {asset?.code ?? ""}</strong> to this address. No memo is needed.
          </p>
          {qr && (
            <div className="qr">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt={`QR code for the payment address ${address}`} width={240} height={240} />
            </div>
          )}
          <div className="address-box stack">
            <span className="mono">{address}</span>
            <div><CopyButton value={address} label="Copy address" /></div>
          </div>
          <button className="button button-primary" onClick={payWithFreighter} disabled={busy}>
            {busy ? "Waiting for signature and confirmation…" : "Pay with Freighter"}
          </button>
          {payError && <Notice tone="error">{payError}</Notice>}
          {sentHash && (
            <Notice tone="good">
              Payment sent. <a href={txUrl(sentHash)} target="_blank" rel="noreferrer">View transaction</a>. This page updates when the vault sees it.
            </Notice>
          )}
          <p className="watch"><Signal /> Watching for payment</p>
          <p className="muted" style={{ fontSize: "0.875rem" }}>
            The address starts with W. Wallets released before late 2026 may not accept it; Freighter 5.52 or
            later does.{asset?.code === "USDC" ? " Paying in USDC requires a USDC trustline on your account." : ""}
          </p>
        </div>
      )}

      <dl className="facts">
        <dt>Due by</dt>
        <dd>{formatDate(invoice.expiresAt)}</dd>
        <dt>Vault</dt>
        <dd><Link className="mono" href={`/till/${till}`}>{shorten(till)}</Link></dd>
        <dt>Merchant</dt>
        <dd className="mono">{data ? shorten(data.owner) : ""}</dd>
      </dl>
      {error && <Notice tone="warn">{error}</Notice>}
    </div>
  );
}
