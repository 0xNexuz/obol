# Obol (working name)

Memo-less checkout for Stellar. Every invoice gets its own `W...` address
(a muxed contract address, CAP-84, Protocol 30 "Bell") on one merchant vault.
The payer sends an ordinary token transfer from any wallet; the invoice id
travels in the asset's `transfer` event as `to_muxed_id`, so no memo is needed
and none can be forgotten.

Built for Stellar Hacks: Full Orbit.

## Status (15 Dec 2026)

| Part | Status |
|---|---|
| `contracts/till` vault + invoice registry | Version 2 (invoice numbers assigned on-chain) is deployed on testnet. 10 unit tests pass locally. |
| `packages/core` W-address helpers, event decoder, reconciler, chain readers | 50 unit tests pass locally. |
| `packages/core` verifier | Run against testnet on 14 Dec 2026: listed the version 2 till's invoices from chain storage, walked 120,000 ledgers of event history and returned `PAID` for invoice 1. |
| `apps/web` API and payment history (`/api/till/[till]`) | 34 unit tests pass (including the Postgres store against a stand-in for the database driver, not a real database). Answers are reused for 3 seconds per vault. Confirmed on the live site on 14 Dec 2026 against testnet: it returned invoice 1 of the vault below as `paid` with the right transaction hash, answered the first request from recent ledgers, and finished loading older history on the next request. |
| `apps/web` pages | Build passes. Eight screens (landing, how it works, start, vault overview, new invoice, invoice detail, unmatched payments, pay page) rendered and checked at desktop and phone widths against the same local stand-in. |
| `apps/web` wallet actions (create vault, create invoice, pay) | On 15 Dec 2026 a new vault was deployed from the app's Start page, an invoice of 100 XLM was created on it from the New invoice page, and a second account paid that invoice with the Pay button, all signed in Freighter (transactions in the second table below). The pay page switched to Paid immediately after the payment (observed by the author). The live API reports that invoice as `paid` with the right payer and transaction hash. Later the same day the owner account used the invoice page's Send refund button (100 XLM back to the payer) and Cancel invoice button, both signed in Freighter (transactions in the second table below); the live API then reported invoice 1 as voided and fully refunded. Still untested on testnet: the app's Withdraw button (the contract and its tests cover that call, and the app's limit checks have unit tests), and paying with other wallets. |
| Postgres (Neon) payment store | Attached to the live site and confirmed on 14 Dec 2026: the API reports `storage: database`, and history loaded by one request was still there on the next. Not yet observed across the network's one-week event window, which is the case it exists for. |
| Deployment | Live at https://obol-nine.vercel.app, built by Vercel from `main` on every push. The first deployment's vault API timed out after 60 seconds because the first sync read a week of ledgers in one request; the sync now answers from recent ledgers and backfills, and that is confirmed working on the live site. |

## Testnet evidence

Current contract (version 2, invoice numbers assigned on-chain):

| What | Value |
|---|---|
| Till contract | `CC3OIBTDIQRCS5EJHXVR2ALHGKWZ4EETB3YY3LHECROCL3T65RCYYBHZ` |
| Wasm hash | `d9911fd8636d87aed274aa5c73b5b0a1b7b4a89c2b9a9378965a4658e849c480` |
| Deploy | [`2b3f9b33…a861`](https://stellar.expert/explorer/testnet/tx/2b3f9b3318e34640f5622ed78cf03f6097a307f60facc89c63e6c4e28b32a861) |
| Invoice 1 created (10 XLM) | [`a209a049…faab`](https://stellar.expert/explorer/testnet/tx/a209a049016e605e6f175fade12c80466c38d58dd0e71c79972558ca5a16faab) |
| Invoice 1 paid at its W address | [`21f7c4f7…990e`](https://stellar.expert/explorer/testnet/tx/21f7c4f7a68c24d5e2a5778ccbe5113b41cac7b9d9726d6adea7dd98d68b990e) |

The payment was sent with the Stellar CLI to
`WC3OIBTDIQRCS5EJHXVR2ALHGKWZ4EETB3YY3LHECROCL3T65RCYYAAAAAAAAAAAAHGFA`.
The native asset contract's `transfer` event for that transaction shows
`to` = the till's `C...` address, `amount` = 100000000 and `to_muxed_id` = 1.
`npm run verify -- CC3OIBTDIQRCS5EJHXVR2ALHGKWZ4EETB3YY3LHECROCL3T65RCYYBHZ`
then reported invoice 1 as `PAID`.

Second vault, made on 15 Dec 2026 (same contract code, new vault owned by a different account):

| What | Value |
|---|---|
| Till contract | `CAVX447AG2B4PHHMQ7LJXZM2UDY42FCHJF7UOLRW3FQ6ETH2WYIPFBR7` |
| Owner | `GDUB4MQDBHX5ZD32BHY6CGEOZJ26DRBJKDD7MCOCMJ27LMFINMTW4CYR` |
| Vault deployed | [`5ac3026a…f799`](https://stellar.expert/explorer/testnet/tx/5ac3026af9157d9c2475350c147ef72f5b39f03fd324202e3d392baedc5df799) |
| Invoice 1 created (100 XLM) | [`027c0643…3127`](https://stellar.expert/explorer/testnet/tx/027c0643f747a635ba7e2e5d178689d3b48755e6836df25dc5d6ddc9cab33127) |
| Invoice 1 paid at its W address | [`8c897ce1…20db`](https://stellar.expert/explorer/testnet/tx/8c897ce1a880323ada63017ec94913c30febea32f0728cacc3104bd484e720db) |
| Invoice 1 refunded in full to the payer (100 XLM, `refund`) | [`a078c43f…ac12`](https://stellar.expert/explorer/testnet/tx/a078c43f0e4a2fab335888254d3576efb77e263194cd812e9774f0415d1aac12) |
| Invoice 1 cancelled (`void_invoice`) | [`e49e6f9d…ecf1`](https://stellar.expert/explorer/testnet/tx/e49e6f9d9c591c7abc024c0dbcad2b64f14c0f51f90af9312858d59d896eecf1) |

Invoice 1 was paid in ledger 6260679 by `GAGPPSKP6I37K4V6QISLC2PBGAAQDXOA6W6TE5BRDXTFPCY5GBKO2SU7`,
a different account from the owner, to
`WAVX447AG2B4PHHMQ7LJXZM2UDY42FCHJF7UOLRW3FQ6ETH2WYIPEAAAAAAAAAAAAFGBA`.
Horizon shows a native-asset transfer of 100 XLM to the till with
`destination_muxed_id` 1 and no memo. The vault's `C...` address can be derived
from the deploy transaction's deployer and salt, and it matches the till above.
Check it yourself: `https://obol-nine.vercel.app/api/till/CAVX447AG2B4PHHMQ7LJXZM2UDY42FCHJF7UOLRW3FQ6ETH2WYIPFBR7`
returned invoice 1 as `paid` after the payment, and as `voided` with `refunded` equal to the full amount after the refund and cancel. Horizon shows the refund as a transfer of 100 XLM from the till to the payer account.

Earlier contract (version 1, ids chosen by the caller; superseded): till
`CCK6VIRC7X65SWKEMH3KWLAX6IB7XWD2DP3SOA4M42OKPXWFEM3KXO6G`, invoice 1 paid in
[`9f99b342…9e1f`](https://stellar.expert/explorer/testnet/tx/9f99b3426a02ca86e20e277a6259608cc7178baffce51662a9c0bc0a5da19e1f).

## How the contract works

- `create_invoice(asset, amount, expires_at, details_hash)` publishes the
  terms and returns the invoice id. Owner only. Ids count up from 1 and are
  never reused; id 0 is never issued.
- `invoice_count()` and `invoice(id)` let anyone list every invoice.
- The payer transfers the asset to the till's `W...` address for that id.
- `refund`, `withdraw`, `void_invoice`, `propose_owner` are owner only.
  `accept_owner` is signed by the proposed owner.

Limit to know about: a Stellar Asset Contract transfer does not call the
receiving contract, so the till cannot see payments. "Paid" is derived off
chain from the asset's transfer events and can be re-derived by anyone.
`refund` is therefore a labelled withdrawal, not an enforced limit.

## How to run

Needs Node 20 or later. From the repository root:

```
npm install
npm run dev
```

Then open http://localhost:3000. No environment variables are required: the
app talks to Stellar testnet and keeps payment history in memory. To create
a vault, create invoices or pay from the browser you need the Freighter
extension (5.52 or later) set to Testnet with a funded testnet account.
Viewing a vault and its pay pages needs no wallet.

Optional settings are listed in `apps/web/.env.example`. Set `DATABASE_URL`
to a Neon Postgres connection string to keep payment history for good; the
tables are created on first use.

Tests:

```
npm test          # 50 library tests + 34 web tests (needs no network)
cargo test        # 10 contract tests (needs Rust)
npm run typecheck
```

Check invoices yourself from chain data (needs network access to testnet):

```
npm run verify -- <TILL_CONTRACT_ID> <INVOICE_ID>
npm run verify -- <TILL_CONTRACT_ID>
npm run address -- <TILL_CONTRACT_ID> <INVOICE_ID>
```

`verify` with an id reads that invoice's terms from the till's storage and
its payments from the asset's transfer events, prints a status, and exits 0
only when the invoice is paid on time. Without an id it lists every invoice.
`address` prints the `W...` address to pay.

Event history is read in windows of 5,000 ledgers, four at a time, because
public RPC servers refuse a single request over a long range. A window
the server still refuses, or one holding more than a page of events, is
split in half and read again. Those servers keep
events for a limited time (about a week on testnet), so the command-line
check stops finding older payments after that. The web app's database is
what keeps them.

## How the web app works

Each screen does one job and leads to the next:

| Route | What it is for | Leads to |
|---|---|---|
| `/` | What Obol is | `/start`, `/how`, the live vault |
| `/how` | The four steps of a payment | `/start` |
| `/start` | Connect a wallet, create or reopen a vault | `/till/<vault>` |
| `/till/<vault>` | Counts and one card per invoice | new invoice, an invoice, unmatched payments |
| `/till/<vault>/new` | Create one invoice | that invoice's page |
| `/till/<vault>/invoice/<id>` | Pay link and payments received | the pay page |
| `/till/<vault>/unmatched` | Money that named no invoice | back to the vault |
| `/pay/<vault>/<id>` | What the customer sees: amount, QR, address, live status | the explorer |

The illustrations in `apps/web/components/art.tsx` are original inline SVG.
All motion is CSS and is switched off under `prefers-reduced-motion`.


- `GET /api/till/<contract>` reads the owner and every invoice from the
  till's storage, fetches only the ledgers it has not seen yet, stores new
  payments, and returns each invoice's status. The first request for a till
  reads only recent ledgers so it answers quickly; older history, back to
  the edge of what the RPC server still holds, is added over the following
  requests, and the dashboard says so while that is happening. If the
  network has already dropped ledgers the server never read, the response
  says so and the dashboard shows a warning.
- The pay link carries the invoice description; the chain stores only its
  SHA-256. The pay page recomputes the hash and refuses to show text that
  does not match.
- The server never holds a key. Creating a vault, creating an invoice and
  paying are each one transaction built in the browser and signed in the
  visitor's own wallet.

Limits: every status check re-reads each invoice from the RPC server, which
is fine for tens of invoices and would need batching beyond that. Only
Stellar Asset Contract tokens are supported, because only their `transfer`
accepts a W address.

## Reconciliation rules

- Only transfers whose recipient is the till count.
- A transfer counts toward the invoice whose id it carries, and no other.
- Each event counts once, however many times it is delivered.
- A payment in the wrong asset never counts; it is listed separately.
- A payment in a ledger that closed after the deadline is late.
- `paid` and `overpaid` need the full amount on time. `paid_late` means the
  amount was only covered by counting late payments.
- Money sent to the plain `C...` address, or to an id nobody issued, is
  listed as unmatched for the owner to resolve.
