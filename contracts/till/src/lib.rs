//! Obol Till: a merchant-owned vault that is paid through muxed contract
//! addresses (CAP-84, `W...`).
//!
//! Each invoice has a `u64` id. The payer sends a Stellar Asset Contract
//! `transfer` to this contract's `W...` address carrying that id. The funds
//! land in this contract's single balance and the asset's own `transfer`
//! event records the id as `to_muxed_id`.
//!
//! What this contract does:
//! - holds the funds, and lets only the owner withdraw or refund them;
//! - numbers invoices 1, 2, 3... and publishes each one's terms (asset,
//!   amount, expiry, hash of the off-chain details), so anyone can list
//!   them and check a payment against them.
//!
//! What it does NOT do: it cannot see incoming payments. A SAC transfer does
//! not call the receiving contract, so "invoice N is paid" is derived off
//! chain from the asset's transfer events. Nothing here stores a paid flag.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN, Env,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 60 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Owner,
    PendingOwner,
    Invoice(u64),
    /// Number of invoices created so far. Invoice ids are `1..=InvoiceCount`.
    InvoiceCount,
}

/// Public terms of an invoice.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Invoice {
    /// The token contract (SAC) the invoice must be paid in.
    pub asset: Address,
    /// Amount due, in the asset's smallest unit.
    pub amount: i128,
    /// Ledger timestamp (seconds) after which a payment counts as late.
    pub expires_at: u64,
    /// SHA-256 of the off-chain invoice document.
    pub details_hash: BytesN<32>,
    /// The owner cancelled the invoice.
    pub voided: bool,
    /// Total sent back to payers through `refund`.
    pub refunded: i128,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvoiceNotFound = 2,
    InvalidAmount = 3,
    InvalidExpiry = 4,
    InvoiceVoided = 5,
    NoPendingOwner = 6,
    Overflow = 7,
}

#[contractevent]
pub struct InvoiceCreated {
    #[topic]
    pub id: u64,
    pub asset: Address,
    pub amount: i128,
    pub expires_at: u64,
    pub details_hash: BytesN<32>,
}

#[contractevent]
pub struct InvoiceVoided {
    #[topic]
    pub id: u64,
}

#[contractevent]
pub struct Refunded {
    #[topic]
    pub id: u64,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Withdrawn {
    #[topic]
    pub asset: Address,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct OwnerChanged {
    pub owner: Address,
}

#[contract]
pub struct Till;

#[contractimpl]
impl Till {
    pub fn __constructor(env: Env, owner: Address) {
        env.storage().instance().set(&DataKey::Owner, &owner);
    }

    pub fn owner(env: Env) -> Address {
        read_owner(&env)
    }

    /// Publish an invoice's terms and return its id. Owner only.
    ///
    /// Ids are assigned here, counting up from 1, so they are never reused
    /// and anyone can list every invoice by reading `1..=invoice_count()`.
    /// Id 0 is never issued.
    pub fn create_invoice(
        env: Env,
        asset: Address,
        amount: i128,
        expires_at: u64,
        details_hash: BytesN<32>,
    ) -> Result<u64, Error> {
        require_owner(&env);
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if expires_at <= env.ledger().timestamp() {
            return Err(Error::InvalidExpiry);
        }
        let id = read_invoice_count(&env)
            .checked_add(1)
            .ok_or(Error::Overflow)?;
        let invoice = Invoice {
            asset: asset.clone(),
            amount,
            expires_at,
            details_hash: details_hash.clone(),
            voided: false,
            refunded: 0,
        };
        write_invoice(&env, id, &invoice);
        write_invoice_count(&env, id);
        InvoiceCreated {
            id,
            asset,
            amount,
            expires_at,
            details_hash,
        }
        .publish(&env);
        Ok(id)
    }

    /// How many invoices exist. Their ids are `1..=invoice_count()`.
    pub fn invoice_count(env: Env) -> u64 {
        read_invoice_count(&env)
    }

    pub fn invoice(env: Env, id: u64) -> Result<Invoice, Error> {
        read_invoice(&env, id)
    }

    /// Cancel an invoice. Owner only. Funds already received stay in the
    /// vault until the owner refunds or withdraws them.
    pub fn void_invoice(env: Env, id: u64) -> Result<(), Error> {
        require_owner(&env);
        let mut invoice = read_invoice(&env, id)?;
        if invoice.voided {
            return Err(Error::InvoiceVoided);
        }
        invoice.voided = true;
        write_invoice(&env, id, &invoice);
        InvoiceVoided { id }.publish(&env);
        Ok(())
    }

    /// Send `amount` of the invoice's asset to `to` and record it against the
    /// invoice. Owner only. The contract cannot verify what the payer sent, so
    /// this is a labelled withdrawal, not an enforced refund limit.
    pub fn refund(env: Env, id: u64, to: Address, amount: i128) -> Result<(), Error> {
        require_owner(&env);
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut invoice = read_invoice(&env, id)?;
        invoice.refunded = invoice
            .refunded
            .checked_add(amount)
            .ok_or(Error::Overflow)?;
        write_invoice(&env, id, &invoice);
        token::Client::new(&env, &invoice.asset).transfer(
            &env.current_contract_address(),
            &to,
            &amount,
        );
        Refunded { id, to, amount }.publish(&env);
        Ok(())
    }

    /// Move funds out of the vault. Owner only.
    pub fn withdraw(env: Env, asset: Address, to: Address, amount: i128) -> Result<(), Error> {
        require_owner(&env);
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        token::Client::new(&env, &asset).transfer(&env.current_contract_address(), &to, &amount);
        Withdrawn { asset, to, amount }.publish(&env);
        Ok(())
    }

    /// Step one of an ownership change. Owner only.
    pub fn propose_owner(env: Env, new_owner: Address) {
        require_owner(&env);
        env.storage()
            .instance()
            .set(&DataKey::PendingOwner, &new_owner);
    }

    /// Step two: the proposed owner accepts, which proves they control the key.
    pub fn accept_owner(env: Env) -> Result<(), Error> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingOwner)
            .ok_or(Error::NoPendingOwner)?;
        pending.require_auth();
        env.storage().instance().set(&DataKey::Owner, &pending);
        env.storage().instance().remove(&DataKey::PendingOwner);
        OwnerChanged { owner: pending }.publish(&env);
        Ok(())
    }
}

fn read_owner(env: &Env) -> Address {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage().instance().get(&DataKey::Owner).unwrap()
}

fn require_owner(env: &Env) {
    read_owner(env).require_auth();
}

fn read_invoice_count(env: &Env) -> u64 {
    env.storage()
        .persistent()
        .get(&DataKey::InvoiceCount)
        .unwrap_or(0)
}

fn write_invoice_count(env: &Env, count: u64) {
    let key = DataKey::InvoiceCount;
    env.storage().persistent().set(&key, &count);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn read_invoice(env: &Env, id: u64) -> Result<Invoice, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Invoice(id))
        .ok_or(Error::InvoiceNotFound)
}

fn write_invoice(env: &Env, id: u64, invoice: &Invoice) {
    let key = DataKey::Invoice(id);
    env.storage().persistent().set(&key, invoice);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

#[cfg(test)]
mod test;
