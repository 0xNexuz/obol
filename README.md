# Obol (working name)

Memo-less checkout for Stellar. Every invoice gets its own `W...` address
(a muxed contract address, CAP-84, Protocol 30 "Bell") on one merchant vault.
The payer sends an ordinary token transfer from any wallet; the invoice id
travels in the asset's `transfer` event as `to_muxed_id`, so no memo is needed
and none can be forgotten.

Built for Stellar Hacks: Full Orbit.

## Status (14 Dec 2026)

| Part | Status |
|---|---|
| `contracts/till` vault + invoice registry | Deployed on testnet. 9 unit tests pass locally. |
| `packages/core` W-address helpers, event decoder, reconciler | Implemented. 41 unit tests pass locally. |
| `packages/core` verifier command | Returned `PAID` for invoice 1 on testnet when started near the payment (`--from 6243400`). The full-history walk is not yet confirmed on testnet. |
| Indexer service (stores events past the RPC retention window) | Not implemented. |
| Web app (create invoice, pay page, dashboard) | Not implemented. |

## Testnet evidence

| What | Value |
|---|---|
| Till contract | `CCK6VIRC7X65SWKEMH3KWLAX6IB7XWD2DP3SOA4M42OKPXWFEM3KXO6G` |
| Deploy | [`d016dc81…a0a3`](https://stellar.expert/explorer/testnet/tx/d016dc81fd58047cbd970a14b47e61e60dec38a192b95555844344e1b8aea0a3) |
| Invoice 1 created (10 XLM) | [`3014acfc…26ac`](https://stellar.expert/explorer/testnet/tx/3014acfcbaad46e524eadef4c16e9778361770c311f0e1f881aeb3db8c3826ac) |
| Invoice 1 paid at its W address | [`9f99b342…9e1f`](https://stellar.expert/explorer/testnet/tx/9f99b3426a02ca86e20e277a6259608cc7178baffce51662a9c0bc0a5da19e1f) |

The payment was sent with the Stellar CLI to
`WCK6VIRC7X65SWKEMH3KWLAX6IB7XWD2DP3SOA4M42OKPXWFEM3KWAAAAAAAAAAAAFH3O`.
The native asset contract's `transfer` event for that transaction shows
`to` = the till's `C...` address, `amount` = 100000000 and `to_muxed_id` = 1.

## How the contract works

- `create_invoice(id, asset, amount, expires_at, details_hash)` publishes the
  terms. Owner only. Ids are never reused.
- The payer transfers the asset to the till's `W...` address for that id.
- `refund`, `withdraw`, `void_invoice`, `propose_owner` are owner only.
  `accept_owner` is signed by the proposed owner.

Limit to know about: a Stellar Asset Contract transfer does not call the
receiving contract, so the till cannot see payments. "Paid" is derived off
chain from the asset's transfer events and can be re-derived by anyone.
`refund` is therefore a labelled withdrawal, not an enforced limit.

## How to run

Contract tests (needs Rust):

```
cargo test
```

Expected: `test result: ok. 9 passed; 0 failed`.

Library tests (needs Node 20 or later):

```
cd packages/core
npm install
npm test
```

Expected: `Tests  41 passed (41)`.

Check an invoice yourself from chain data (needs network access to testnet):

```
cd packages/core
npm run verify -- CCK6VIRC7X65SWKEMH3KWLAX6IB7XWD2DP3SOA4M42OKPXWFEM3KXO6G 1
```

This reads the invoice terms from the till's storage and the payments from
the asset's transfer events, then prints a status. It exits 0 only when the
invoice is paid on time. Public RPC servers keep events for a limited window
(about a week on testnet), so the check stops finding old payments after that.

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
