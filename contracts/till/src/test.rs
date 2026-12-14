#![cfg(test)]
extern crate std;
use std::string::ToString;

use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _, MuxedAddress as _},
    token::{StellarAssetClient, TokenClient},
    xdr::{ContractEventBody, ScVal},
    Address, BytesN, Env, MuxedAddress,
};

use crate::{Error, Invoice, Till, TillClient};

struct Setup<'a> {
    env: Env,
    owner: Address,
    payer: Address,
    till: TillClient<'a>,
    asset: Address,
    token: TokenClient<'a>,
}

/// Deploys the till and a Stellar Asset Contract, and gives the payer 1,000.
fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.ledger().set_timestamp(1_000);
    let owner = Address::generate(&env);
    let payer = Address::generate(&env);
    let issuer = Address::generate(&env);

    let till_id = env.register(Till, (&owner,));
    let till = TillClient::new(&env, &till_id);

    let sac = env.register_stellar_asset_contract_v2(issuer);
    let asset = sac.address();
    env.mock_all_auths();
    StellarAssetClient::new(&env, &asset).mint(&payer, &1_000);
    let token = TokenClient::new(&env, &asset);

    Setup {
        env,
        owner,
        payer,
        till,
        asset,
        token,
    }
}

fn hash(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

/// The `to_muxed_id` values of every SAC transfer event emitted so far.
fn muxed_ids(env: &Env) -> std::vec::Vec<u64> {
    let mut ids = std::vec::Vec::new();
    for event in env.events().all().events() {
        let ContractEventBody::V0(body) = &event.body;
        if let ScVal::Map(Some(map)) = &body.data {
            for entry in map.iter() {
                if entry.key == ScVal::Symbol("to_muxed_id".try_into().unwrap()) {
                    if let ScVal::U64(id) = entry.val {
                        ids.push(id);
                    }
                }
            }
        }
    }
    ids
}

#[test]
fn creates_and_reads_an_invoice() {
    let s = setup();
    assert_eq!(s.till.invoice_count(), 0);
    let id = s
        .till
        .create_invoice(&s.asset, &250, &2_000, &hash(&s.env, 1));
    assert_eq!(id, 1);
    assert_eq!(s.till.invoice_count(), 1);
    assert_eq!(
        s.till.invoice(&1),
        Invoice {
            asset: s.asset.clone(),
            amount: 250,
            expires_at: 2_000,
            details_hash: hash(&s.env, 1),
            voided: false,
            refunded: 0,
        }
    );
    assert_eq!(s.till.owner(), s.owner);
}

#[test]
fn rejects_bad_invoices() {
    let s = setup();
    let h = hash(&s.env, 1);
    assert_eq!(
        s.till.try_create_invoice(&s.asset, &0, &2_000, &h),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.till.try_create_invoice(&s.asset, &-5, &2_000, &h),
        Err(Ok(Error::InvalidAmount))
    );
    // Expiry equal to "now" is already expired.
    assert_eq!(
        s.till.try_create_invoice(&s.asset, &10, &1_000, &h),
        Err(Ok(Error::InvalidExpiry))
    );
    // Rejected attempts do not use up an id.
    assert_eq!(s.till.invoice_count(), 0);
    assert_eq!(s.till.create_invoice(&s.asset, &10, &2_000, &h), 1);
    assert_eq!(s.till.try_invoice(&0), Err(Ok(Error::InvoiceNotFound)));
    assert_eq!(s.till.try_invoice(&2), Err(Ok(Error::InvoiceNotFound)));
}

/// The core mechanism: a payment to the till's W address lands in the till's
/// one balance and the asset's transfer event carries the invoice id.
#[test]
fn payment_to_w_address_carries_the_invoice_id() {
    let s = setup();
    s.till
        .create_invoice(&s.asset, &250, &2_000, &hash(&s.env, 1));

    let pay_to = MuxedAddress::new(&s.till.address, 1);
    assert!(pay_to.to_strkey().to_string().starts_with('W'));

    s.token.transfer(&s.payer, &pay_to, &250);

    assert_eq!(muxed_ids(&s.env), std::vec![1]);
    assert_eq!(s.token.balance(&s.till.address), 250);
    assert_eq!(s.token.balance(&s.payer), 750);
}

/// Two invoices share one balance; only the events tell them apart.
#[test]
fn two_invoices_share_one_balance() {
    let s = setup();
    s.token
        .transfer(&s.payer, MuxedAddress::new(&s.till.address, 1), &100);
    assert_eq!(muxed_ids(&s.env), std::vec![1]);
    s.token
        .transfer(&s.payer, MuxedAddress::new(&s.till.address, 2), &40);
    assert_eq!(muxed_ids(&s.env), std::vec![2]);
    assert_eq!(s.token.balance(&s.till.address), 140);
}

/// A payment to the plain C address has no id, so it cannot be matched.
#[test]
fn payment_to_plain_address_has_no_id() {
    let s = setup();
    s.token.transfer(&s.payer, &s.till.address, &100);
    assert_eq!(muxed_ids(&s.env), std::vec::Vec::<u64>::new());
    assert_eq!(s.token.balance(&s.till.address), 100);
}

#[test]
fn owner_withdraws_and_refunds() {
    let s = setup();
    s.till
        .create_invoice(&s.asset, &300, &2_000, &hash(&s.env, 1));
    s.token
        .transfer(&s.payer, MuxedAddress::new(&s.till.address, 1), &300);

    s.till.refund(&1, &s.payer, &50);
    s.till.refund(&1, &s.payer, &25);
    assert_eq!(s.till.invoice(&1).refunded, 75);
    assert_eq!(s.token.balance(&s.payer), 775);

    s.till.withdraw(&s.asset, &s.owner, &225);
    assert_eq!(s.token.balance(&s.owner), 225);
    assert_eq!(s.token.balance(&s.till.address), 0);

    // Nothing left: both paths fail rather than going negative.
    assert!(s.till.try_withdraw(&s.asset, &s.owner, &1).is_err());
    assert!(s.till.try_refund(&1, &s.payer, &1).is_err());
    assert_eq!(s.till.invoice(&1).refunded, 75);

    assert_eq!(
        s.till.try_withdraw(&s.asset, &s.owner, &0),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.till.try_refund(&1, &s.payer, &0),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.till.try_refund(&404, &s.payer, &1),
        Err(Ok(Error::InvoiceNotFound))
    );
}

#[test]
fn voids_once() {
    let s = setup();
    s.till
        .create_invoice(&s.asset, &10, &2_000, &hash(&s.env, 1));
    s.till.void_invoice(&1);
    assert!(s.till.invoice(&1).voided);
    assert_eq!(s.till.try_void_invoice(&1), Err(Ok(Error::InvoiceVoided)));
    // A voided id is never reissued: the next invoice gets a new number.
    assert_eq!(
        s.till
            .create_invoice(&s.asset, &10, &2_000, &hash(&s.env, 1)),
        2
    );
    assert!(s.till.invoice(&1).voided);
    assert!(!s.till.invoice(&2).voided);
}

/// Ids count up from 1 and each invoice keeps its own terms.
#[test]
fn numbers_invoices_in_order() {
    let s = setup();
    for expected in 1..=5u64 {
        let id = s.till.create_invoice(
            &s.asset,
            &(expected as i128 * 10),
            &2_000,
            &hash(&s.env, expected as u8),
        );
        assert_eq!(id, expected);
    }
    assert_eq!(s.till.invoice_count(), 5);
    assert_eq!(s.till.invoice(&3).amount, 30);
    assert_eq!(s.till.invoice(&3).details_hash, hash(&s.env, 3));
    assert_eq!(s.till.try_invoice(&6), Err(Ok(Error::InvoiceNotFound)));
}

/// With no signatures at all, every owner-only call must fail.
#[test]
fn strangers_cannot_call_owner_functions() {
    let s = setup();
    s.till
        .create_invoice(&s.asset, &10, &2_000, &hash(&s.env, 1));
    s.token
        .transfer(&s.payer, MuxedAddress::new(&s.till.address, 1), &10);

    s.env.set_auths(&[]);
    let stranger = Address::generate(&s.env);
    assert!(s
        .till
        .try_create_invoice(&s.asset, &10, &2_000, &hash(&s.env, 2))
        .is_err());
    assert!(s.till.try_void_invoice(&1).is_err());
    assert!(s.till.try_refund(&1, &stranger, &10).is_err());
    assert!(s.till.try_withdraw(&s.asset, &stranger, &10).is_err());
    assert!(s.till.try_propose_owner(&stranger).is_err());
    assert!(s.till.try_accept_owner().is_err());

    assert_eq!(s.token.balance(&s.till.address), 10);
    assert_eq!(s.till.invoice_count(), 1);
    assert_eq!(s.till.owner(), s.owner);
    assert!(!s.till.invoice(&1).voided);
}

#[test]
fn ownership_moves_in_two_steps() {
    let s = setup();
    assert_eq!(s.till.try_accept_owner(), Err(Ok(Error::NoPendingOwner)));
    let next = Address::generate(&s.env);
    s.till.propose_owner(&next);
    assert_eq!(s.till.owner(), s.owner);
    s.till.accept_owner();
    assert_eq!(s.till.owner(), next);
    assert_eq!(s.till.try_accept_owner(), Err(Ok(Error::NoPendingOwner)));
}
