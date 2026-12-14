# Obol (working name)

Memo-less checkout for Stellar. Every invoice gets its own `W...` address
(a muxed contract address, CAP-84, Protocol 30 "Bell") on one merchant vault.
The payer sends an ordinary token transfer from any wallet; the invoice id
travels in the asset's `transfer` event as `to_muxed_id`, so no memo is needed
and none can be forgotten.

Built for Stellar Hacks: Full Orbit.

## Status (11 Dec 2026)

| Part | Status |
|---|---|
| `contracts/till` vault + invoice registry | Implemented. 9 unit tests pass locally (soroban-sdk 30.0.0 test host). |
| Testnet deployment | Not done. No contract ID or transaction hash exists yet. |
| Reconciler (events to invoice status) | Not implemented. |
| Web app (create invoice, pay page, dashboard) | Not implemented. |
| Independent verifier CLI | Not implemented. |

Nothing here has run on a public network yet.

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

```
cargo test
```

Expected: `test result: ok. 9 passed; 0 failed`.
