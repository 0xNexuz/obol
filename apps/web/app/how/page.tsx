import type { Metadata } from "next";
import Link from "next/link";
import { TableArt } from "@/components/art";

export const metadata: Metadata = { title: "How Obol works" };

export default function How() {
  return (
    <div className="stack-lg">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">How it works</p>
          <h1>Four parts, one payment.</h1>
          <p>
            Stellar payments to a shared account usually need a memo to say who they are from. Forget it and
            the money is hard to trace. Obol puts the invoice number inside the address instead.
          </p>
        </div>
        <div className="art-wrap" style={{ maxWidth: 400, margin: "0 auto", width: "100%" }}>
          <TableArt title="A round table seen from above, split into four coloured quarters for invoice, pay link, payment and check, around a centre that reads: No memo. Ever." />
        </div>
      </section>

      <ol className="steps">
        <li>
          <h3>Create an invoice</h3>
          <p className="muted">Your vault contract numbers it and stores the amount, asset, due time and a fingerprint of the description.</p>
        </li>
        <li>
          <h3>Share the pay link</h3>
          <p className="muted">The link shows a QR code and a W address: your vault&apos;s address with the invoice number packed in.</p>
        </li>
        <li>
          <h3>The customer pays</h3>
          <p className="muted">An ordinary token transfer from any wallet that accepts W addresses. The token contract records the invoice number in its payment event.</p>
        </li>
        <li>
          <h3>Anyone can check</h3>
          <p className="muted">Paid, part paid, late or wrong asset is worked out from public chain data, so nobody has to take the merchant&apos;s word for it.</p>
        </li>
      </ol>

      <section className="card stack">
        <h2>What Obol does not do</h2>
        <p className="muted">
          It never holds a key or your money: funds sit in a contract only your wallet can withdraw from. It
          runs on testnet only, and it supports Stellar asset tokens (XLM, USDC), because only their transfers
          accept a W address.
        </p>
        <div className="row">
          <Link className="button button-primary" href="/start">Create a vault</Link>
        </div>
      </section>
    </div>
  );
}
