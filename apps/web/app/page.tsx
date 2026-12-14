import Link from "next/link";
import { TilesArt } from "@/components/art";
import { DEMO_TILL } from "@/lib/config";

export default function Home() {
  return (
    <div className="stack-lg">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Checkout for Stellar</p>
          <h1>
            Every invoice gets <em>its own address</em>.
          </h1>
          <p>
            No memos. Each invoice is paid at a unique W address on a vault you own, so a payment can never
            arrive without saying what it was for.
          </p>
          <div className="row">
            <Link className="button button-primary" href="/start">
              Get started
            </Link>
            <Link className="button button-ghost" href="/how">
              How it works
            </Link>
          </div>
        </div>
        <div className="art-wrap">
          <TilesArt title="Five tiles in a rising row: an invoice, a QR code, a W address, a vault and a tick, with a coin hopping from one to the next." />
        </div>
      </section>

      <section className="gallery" aria-label="Where to go next">
        <Link className="card card-link" href={`/till/${DEMO_TILL}`}>
          <p className="eyebrow">Live on testnet</p>
          <h3>Look inside a real vault</h3>
          <p className="muted">A vault with a paid invoice you can check against the chain.</p>
          <span className="go">Open the vault</span>
        </Link>
        <Link className="card card-link" href="/how">
          <p className="eyebrow">Four steps</p>
          <h3>From invoice to paid</h3>
          <p className="muted">What happens between creating an invoice and seeing the money.</p>
          <span className="go">See the steps</span>
        </Link>
        <Link className="card card-link" href="/start">
          <p className="eyebrow">Two minutes</p>
          <h3>Create your own vault</h3>
          <p className="muted">One transaction from your wallet. Obol never holds your funds.</p>
          <span className="go">Start</span>
        </Link>
      </section>
    </div>
  );
}
