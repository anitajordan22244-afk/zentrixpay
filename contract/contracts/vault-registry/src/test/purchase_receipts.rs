// ── Duplicate receipt buyer normalization (#683) ──────────────────────────────
//
// The duplicate-receipt guard is keyed on the exact `(resource_id, buyer)`
// pair stored in `DataKey::PurchaseReceipt`. These tests verify:
//
//   • Different buyers on the same resource each get their own independent
//     slot — a receipt for buyer A must not prevent buyer B from anchoring.
//   • The same buyer on different resources each get their own slot — a
//     receipt on resource X must not prevent an anchor on resource Y.
//   • A re-anchor attempt for an existing `(resource_id, buyer)` pair always
//     fails with `DuplicateReceipt`, regardless of the new hash supplied.
//   • A failed duplicate attempt leaves the original anchor intact and
//     readable from storage.
//   • Looking up `get_purchase_receipt` with a buyer address that has no
//     anchor for that resource returns `NotFound` (not another buyer's data).

/// Two distinct buyers anchoring to the same resource are independent —
/// buyer B's anchor must succeed even though buyer A already has one.
#[test]
fn anchor_purchase_receipt_different_buyers_same_resource_are_independent() {
    let (env, creator, client) = setup();
    let admin = Address::generate(&env);
    let service = Address::generate(&env);
    let buyer_a = Address::generate(&env);
    let buyer_b = Address::generate(&env);
    let id = String::from_str(&env, "normres1");

    client.nominate_new_admin(&admin);
    client.add_verifier(&service);
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://norm1"),
        &empty_tags(&env),
    );

    let hash_a = String::from_str(&env, "hashbuyera");
    let hash_b = String::from_str(&env, "hashbuyerb");

    // Anchor for buyer A succeeds.
    client.anchor_purchase_receipt(&service, &id, &buyer_a, &hash_a);

    // Anchor for buyer B on the same resource must also succeed — different
    // buyer means a different storage key.
    client.anchor_purchase_receipt(&service, &id, &buyer_b, &hash_b);

    let anchor_a = client.get_purchase_receipt(&id, &buyer_a);
    let anchor_b = client.get_purchase_receipt(&id, &buyer_b);

    assert_eq!(anchor_a.buyer, buyer_a);
    assert_eq!(anchor_a.receipt_hash, hash_a);
    assert_eq!(anchor_b.buyer, buyer_b);
    assert_eq!(anchor_b.receipt_hash, hash_b);

    // The two anchors are distinct entries — different hashes, different buyers.
    assert_ne!(
        anchor_a.receipt_hash, anchor_b.receipt_hash,
        "each buyer must have their own independent receipt slot"
    );
}

/// The same buyer can anchor to two different resources — the key is the
/// full `(resource_id, buyer)` pair, not just the buyer.
#[test]
fn anchor_purchase_receipt_same_buyer_different_resources_are_independent() {
    let (env, creator, client) = setup();
    let admin = Address::generate(&env);
    let service = Address::generate(&env);
    let buyer = Address::generate(&env);
    let id1 = String::from_str(&env, "normres2a");
    let id2 = String::from_str(&env, "normres2b");

    client.nominate_new_admin(&admin);
    client.add_verifier(&service);
    client.register(
        &creator,
        &id1,
        &100i128,
        &String::from_str(&env, "ipfs://norm2a"),
        &empty_tags(&env),
    );
    client.register(
        &creator,
        &id2,
        &200i128,
        &String::from_str(&env, "ipfs://norm2b"),
        &empty_tags(&env),
    );

    let hash1 = String::from_str(&env, "hashres1");
    let hash2 = String::from_str(&env, "hashres2");

    client.anchor_purchase_receipt(&service, &id1, &buyer, &hash1);
    client.anchor_purchase_receipt(&service, &id2, &buyer, &hash2);

    let anchor1 = client.get_purchase_receipt(&id1, &buyer);
    let anchor2 = client.get_purchase_receipt(&id2, &buyer);

    assert_eq!(anchor1.resource_id, id1);
    assert_eq!(anchor1.receipt_hash, hash1);
    assert_eq!(anchor2.resource_id, id2);
    assert_eq!(anchor2.receipt_hash, hash2);
}

/// A re-anchor attempt with a different hash for an already-anchored
/// `(resource_id, buyer)` pair must be rejected with `DuplicateReceipt`.
#[test]
fn anchor_purchase_receipt_duplicate_with_different_hash_still_errors() {
    let (env, creator, client) = setup();
    let admin = Address::generate(&env);
    let service = Address::generate(&env);
    let buyer = Address::generate(&env);
    let id = String::from_str(&env, "normres3");

    client.nominate_new_admin(&admin);
    client.add_verifier(&service);
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://norm3"),
        &empty_tags(&env),
    );

    let original_hash = String::from_str(&env, "originalhash");
    let new_hash = String::from_str(&env, "differenthash");

    client.anchor_purchase_receipt(&service, &id, &buyer, &original_hash);

    // A second anchor for the same pair with a *different* hash must fail.
    assert_eq!(
        client.try_anchor_purchase_receipt(&service, &id, &buyer, &new_hash),
        Err(Ok(Error::DuplicateReceipt)),
        "changing the hash must not bypass duplicate detection"
    );
}

/// After a failed duplicate anchor, the original anchor is preserved in
/// storage — the collision must not corrupt or overwrite the stored value.
#[test]
fn anchor_purchase_receipt_failed_duplicate_preserves_original() {
    let (env, creator, client) = setup();
    let admin = Address::generate(&env);
    let service = Address::generate(&env);
    let buyer = Address::generate(&env);
    let id = String::from_str(&env, "normres4");

    client.nominate_new_admin(&admin);
    client.add_verifier(&service);
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://norm4"),
        &empty_tags(&env),
    );

    env.ledger().set_sequence_number(42);
    let original_hash = String::from_str(&env, "canonicalhash");
    client.anchor_purchase_receipt(&service, &id, &buyer, &original_hash);

    // Attempt a duplicate (must fail).
    let _ = client.try_anchor_purchase_receipt(
        &service,
        &id,
        &buyer,
        &String::from_str(&env, "intruderhash"),
    );

    // The original anchor must be readable and unchanged.
    let anchor = client.get_purchase_receipt(&id, &buyer);
    assert_eq!(
        anchor.receipt_hash, original_hash,
        "original receipt hash must survive a failed duplicate attempt"
    );
    assert_eq!(
        anchor.ledger, 42,
        "ledger timestamp must not be updated by a failed duplicate attempt"
    );
    assert_eq!(anchor.buyer, buyer);
    assert_eq!(anchor.resource_id, id);
}

/// `get_purchase_receipt` returns `NotFound` for a buyer that has no anchor
/// for the given resource, even when another buyer does have one.
#[test]
fn get_purchase_receipt_returns_not_found_for_unknown_buyer() {
    let (env, creator, client) = setup();
    let admin = Address::generate(&env);
    let service = Address::generate(&env);
    let buyer_with_receipt = Address::generate(&env);
    let buyer_without_receipt = Address::generate(&env);
    let id = String::from_str(&env, "normres5");

    client.nominate_new_admin(&admin);
    client.add_verifier(&service);
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://norm5"),
        &empty_tags(&env),
    );

    client.anchor_purchase_receipt(
        &service,
        &id,
        &buyer_with_receipt,
        &String::from_str(&env, "knownhash"),
    );

    // A different buyer address must not resolve to the other buyer's anchor.
    assert_eq!(
        client.try_get_purchase_receipt(&id, &buyer_without_receipt),
        Err(Ok(Error::NotFound)),
        "get_purchase_receipt must not leak another buyer's anchor"
    );
}

/// Each buyer's duplicate guard is independent: buyer A's anchor must not
/// affect buyer B's ability to anchor, and neither affects the other's
/// duplicate detection.
#[test]
fn anchor_purchase_receipt_duplicate_guard_is_per_buyer() {
    let (env, creator, client) = setup();
    let admin = Address::generate(&env);
    let service = Address::generate(&env);
    let buyer_a = Address::generate(&env);
    let buyer_b = Address::generate(&env);
    let id = String::from_str(&env, "normres6");

    client.nominate_new_admin(&admin);
    client.add_verifier(&service);
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://norm6"),
        &empty_tags(&env),
    );

    // Anchor both buyers.
    client.anchor_purchase_receipt(
        &service,
        &id,
        &buyer_a,
        &String::from_str(&env, "hashofa"),
    );
    client.anchor_purchase_receipt(
        &service,
        &id,
        &buyer_b,
        &String::from_str(&env, "hashofb"),
    );

    // Re-anchoring buyer A still errors — buyer B's anchor is irrelevant.
    assert_eq!(
        client.try_anchor_purchase_receipt(
            &service,
            &id,
            &buyer_a,
            &String::from_str(&env, "newhasha")
        ),
        Err(Ok(Error::DuplicateReceipt)),
        "buyer A duplicate guard must fire independently of buyer B"
    );

    // Re-anchoring buyer B also errors.
    assert_eq!(
        client.try_anchor_purchase_receipt(
            &service,
            &id,
            &buyer_b,
            &String::from_str(&env, "newhashb")
        ),
        Err(Ok(Error::DuplicateReceipt)),
        "buyer B duplicate guard must fire independently of buyer A"
    );
}

// ── Reporting anchor failures as events ──────────────────────────────────────

fn setup_with_anchor_service<'a>() -> (Env, Address, Address, VaultRegistryClient<'a>) {
    let (env, creator, _admin, client) = setup_with_admin();
    let service = Address::generate(&env);
    client.add_verifier(&service);
    (env, creator, service, client)
}

fn last_anchor_failure(env: &Env, expected_id: &String) -> AnchorFailure {
    let all = env.events().all();
    let (_cid, topics, data) = all.get_unchecked(all.len() - 1);
    assert_eq!(
        topics.len(),
        2,
        "anchrfail topics are (symbol, resource_id)"
    );

    let topic: Symbol = Symbol::try_from_val(env, &topics.get(0).unwrap()).unwrap();
    assert_eq!(topic, symbol_short!("anchrfail"));
    let topic_id: String = String::try_from_val(env, &topics.get(1).unwrap()).unwrap();
    assert_eq!(&topic_id, expected_id);

    AnchorFailure::try_from_val(env, &data).unwrap()
}

#[test]
fn attempt_anchor_purchase_receipt_succeeds_like_the_reverting_variant() {
    let (env, creator, service, client) = setup_with_anchor_service();
    let id = register_default(&env, &creator, &client, "attanch1");
    let buyer = Address::generate(&env);
    let hash = String::from_str(&env, "sha256ok");

    assert!(client.attempt_anchor_purchase_receipt(&service, &id, &buyer, &hash));

    let all = env.events().all();
    let (_cid, topics, _data) = all.get_unchecked(all.len() - 1);
    let topic: Symbol = Symbol::try_from_val(&env, &topics.get(0).unwrap()).unwrap();
    assert_eq!(topic, symbol_short!("anchor"));

    let anchor = client.get_purchase_receipt(&id, &buyer);
    assert_eq!(anchor.receipt_hash, hash);
    assert_eq!(anchor.buyer, buyer);
}

#[test]
fn attempt_anchor_reports_unknown_resource() {
    let (env, _creator, service, client) = setup_with_anchor_service();
    let missing = String::from_str(&env, "attnores");
    let buyer = Address::generate(&env);
    let hash = String::from_str(&env, "sha256missing");

    assert!(!client.attempt_anchor_purchase_receipt(&service, &missing, &buyer, &hash));

    let failure = last_anchor_failure(&env, &missing);
    assert_eq!(failure.reason, AnchorFailureReason::ResourceNotFound);
    assert_eq!(failure.buyer, buyer);
    assert_eq!(failure.receipt_hash, hash);
    assert_eq!(failure.ledger, env.ledger().sequence());
}

#[test]
fn attempt_anchor_reports_empty_and_oversized_receipt_hash() {
    let (env, creator, service, client) = setup_with_anchor_service();
    let id = register_default(&env, &creator, &client, "attbadhsh");
    let buyer = Address::generate(&env);

    assert!(!client.attempt_anchor_purchase_receipt(
        &service,
        &id,
        &buyer,
        &String::from_str(&env, "")
    ));
    assert_eq!(
        last_anchor_failure(&env, &id).reason,
        AnchorFailureReason::InvalidReceiptHash
    );

    let too_long = String::from_str(&env, &"a".repeat(MAX_TX_HASH_LEN as usize + 1));
    assert!(!client.attempt_anchor_purchase_receipt(&service, &id, &buyer, &too_long));
    assert_eq!(
        last_anchor_failure(&env, &id).reason,
        AnchorFailureReason::InvalidReceiptHash
    );

    assert_eq!(
        client.try_get_purchase_receipt(&id, &buyer),
        Err(Ok(Error::NotFound))
    );
}

#[test]
fn attempt_anchor_reports_duplicate_and_preserves_the_original() {
    let (env, creator, service, client) = setup_with_anchor_service();
    let id = register_default(&env, &creator, &client, "attdup");
    let buyer = Address::generate(&env);
    let original = String::from_str(&env, "sha256first");

    client.anchor_purchase_receipt(&service, &id, &buyer, &original);

    let replacement = String::from_str(&env, "sha256second");
    assert!(!client.attempt_anchor_purchase_receipt(&service, &id, &buyer, &replacement));

    let failure = last_anchor_failure(&env, &id);
    assert_eq!(failure.reason, AnchorFailureReason::DuplicateReceipt);
    assert_eq!(
        failure.receipt_hash, replacement,
        "the failure event carries the rejected hash, not the stored one"
    );
    assert_eq!(
        client.get_purchase_receipt(&id, &buyer).receipt_hash,
        original,
        "a rejected attempt must leave the canonical anchor untouched"
    );
}

#[test]
fn attempt_anchor_failure_reasons_match_the_reverting_variant_errors() {
    let (env, creator, service, client) = setup_with_anchor_service();
    let id = register_default(&env, &creator, &client, "attparity");
    let buyer = Address::generate(&env);
    let missing = String::from_str(&env, "attparityx");
    let good = String::from_str(&env, "sha256parity");

    assert!(!client.attempt_anchor_purchase_receipt(&service, &missing, &buyer, &good));
    let reported = last_anchor_failure(&env, &missing).reason;
    assert_eq!(
        client.try_anchor_purchase_receipt(&service, &missing, &buyer, &good),
        Err(Ok(reported.as_error()))
    );

    let empty = String::from_str(&env, "");
    assert!(!client.attempt_anchor_purchase_receipt(&service, &id, &buyer, &empty));
    let reported = last_anchor_failure(&env, &id).reason;
    assert_eq!(
        client.try_anchor_purchase_receipt(&service, &id, &buyer, &empty),
        Err(Ok(reported.as_error()))
    );

    client.anchor_purchase_receipt(&service, &id, &buyer, &good);
    assert!(!client.attempt_anchor_purchase_receipt(&service, &id, &buyer, &good));
    let reported = last_anchor_failure(&env, &id).reason;
    assert_eq!(
        client.try_anchor_purchase_receipt(&service, &id, &buyer, &good),
        Err(Ok(reported.as_error()))
    );
}

#[test]
fn attempt_anchor_still_reverts_for_a_non_verifier() {
    let (env, creator, _service, client) = setup_with_anchor_service();
    let id = register_default(&env, &creator, &client, "attauth");
    let stranger = Address::generate(&env);
    let buyer = Address::generate(&env);

    assert_eq!(
        client.try_attempt_anchor_purchase_receipt(
            &stranger,
            &id,
            &buyer,
            &String::from_str(&env, "sha256stranger")
        ),
        Err(Ok(Error::NotVerifier))
    );
}

#[test]
fn attempt_anchor_still_reverts_for_a_malformed_resource_id() {
    let (env, _creator, service, client) = setup_with_anchor_service();
    let buyer = Address::generate(&env);

    assert_eq!(
        client.try_attempt_anchor_purchase_receipt(
            &service,
            &String::from_str(&env, "NOT A VALID ID"),
            &buyer,
            &String::from_str(&env, "sha256bad")
        ),
        Err(Ok(Error::InvalidResourceId))
    );
}

// ── Override flow ────────────────────────────────────────────────────────────

#[test]
fn override_purchase_receipt_anchor_updates_existing_anchor() {
    let (env, creator, admin, client) = setup_with_admin();
    let service = Address::generate(&env);
    client.add_verifier(&service);
    let id = register_default(&env, &creator, &client, "ovrride1");
    let buyer = Address::generate(&env);
    
    let original = String::from_str(&env, "originalhash");
    client.anchor_purchase_receipt(&service, &id, &buyer, &original);
    
    let replacement = String::from_str(&env, "replacementhash");
    client.override_purchase_receipt_anchor(&admin, &id, &buyer, &replacement);
    
    let anchor = client.get_purchase_receipt(&id, &buyer);
    assert_eq!(anchor.receipt_hash, replacement);
    assert_eq!(anchor.buyer, buyer);
}

#[test]
fn override_purchase_receipt_anchor_fails_if_not_found() {
    let (env, creator, admin, client) = setup_with_admin();
    let id = register_default(&env, &creator, &client, "ovrride2");
    let buyer = Address::generate(&env);
    
    let hash = String::from_str(&env, "somehash");
    assert_eq!(
        client.try_override_purchase_receipt_anchor(&admin, &id, &buyer, &hash),
        Err(Ok(Error::NotFound))
    );
}

#[test]
fn override_purchase_receipt_anchor_reverts_for_non_admin() {
    let (env, creator, _admin, client) = setup_with_admin();
    let service = Address::generate(&env);
    client.add_verifier(&service);
    let id = register_default(&env, &creator, &client, "ovrride3");
    let buyer = Address::generate(&env);
    let stranger = Address::generate(&env);
    
    let original = String::from_str(&env, "originalhash");
    client.anchor_purchase_receipt(&service, &id, &buyer, &original);
    
    let hash = String::from_str(&env, "newhash");
    assert_eq!(
        client.try_override_purchase_receipt_anchor(&service, &id, &buyer, &hash),
        Err(Ok(Error::Unauthorized))
    );
    assert_eq!(
        client.try_override_purchase_receipt_anchor(&stranger, &id, &buyer, &hash),
        Err(Ok(Error::Unauthorized))
    );
}

// ── Property-based / fuzz testing ideas (#376) ───────────────────────────────
//
// The tests below are recorded as `#[ignore]`d proptest-style cases so the
// property plan lives next to the unit tests even where the full fuzzing
// harness is not yet wired up. Each case documents the invariant it targets
// and can be enabled once `proptest` is added to the test dependencies.
//
// Amount handling
// ---------------
//   P1. Positive amounts: for any registered resource with amount > 0, an
//       anchor by a fresh buyer succeeds and the stored anchor echoes the
//       buyer, resource_id and receipt_hash exactly.
//   P2. Exact price equality: the anchor never mutates the resource's stored
//       price; `get_resource(...).price` is byte-for-byte equal before and
//       after any number of anchors.
//   P3. Zero / negative amounts: registering with amount <= 0 is rejected
//       (never silently accepted), and no receipt can be anchored against a
//       resource that failed to register.
//   P4. Overflow: amounts near `i128::MAX` either register successfully and
//       round-trip unchanged, or are rejected with an error — never wrapped
//       or truncated.
//
// Duplicate receipt behavior
// --------------------------
//   P5. Same (resource_id, buyer) pair: any second anchor attempt, for any
//       hash (including the identical hash), fails with
//       `Error::DuplicateReceipt`.
//   P6. Independence: for any two distinct buyers on the same resource, and
//       for any one buyer across two distinct resources, both anchors succeed
//       and each lookup returns its own hash.
//   P7. Preservation: after a rejected duplicate attempt, the original
//       anchor's hash, buyer, resource_id and ledger are unchanged.
//
// Ordering guarantees
// -------------------
//   P8. Ledger ordering: anchors recorded at increasing ledger sequence
//       numbers store strictly non-decreasing `anchor.ledger` values, and a
//       later anchor never rewrites an earlier anchor's ledger.
//   P9. Independent slots: the set of stored anchors is exactly the set of
//       (resource_id, buyer) pairs that were successfully anchored — no
//       cross-talk between slots.
//  P10. Deterministic lookup: `get_purchase_receipt` is idempotent — repeated
//       calls for the same pair return identical values, and calls for any
//       pair never anchored return `Error::NotFound`.

/// P1/P2: anchoring a receipt for a positive-amount resource succeeds and
/// leaves the resource price untouched.
#[test]
#[ignore = "property test idea (#376): enable with proptest harness"]
fn prop_anchor_preserves_resource_price() {
    let (env, creator, client) = setup();
    let admin = Address::generate(&env);
    let service = Address::generate(&env);
    let buyer = Address::generate(&env);
    let id = String::from_str(&env, "propamt1");

    client.nominate_new_admin(&admin);
    client.add_verifier(&service);
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://propamt1"),
        &empty_tags(&env),
    );

    let before = client.get_resource(&id).price;
    client.anchor_purchase_receipt(
        &service,
        &id,
        &buyer,
        &String::from_str(&env, "propamt1hash"),
    );
    let after = client.get_resource(&id).price;

    assert_eq!(before, after, "anchoring must not mutate the resource price");
    assert_eq!(client.get_purchase_receipt(&id, &buyer).buyer, buyer);
}

/// P3: a resource registered with a zero amount must be rejected, and no
/// receipt can be anchored against it.
#[test]
#[ignore = "property test idea (#376): enable with proptest harness"]
fn prop_zero_amount_registration_is_rejected() {
    let (env, creator, client) = setup();
    let admin = Address::generate(&env);
    let service = Address::generate(&env);
    let buyer = Address::generate(&env);
    let id = String::from_str(&env, "propamt0");

    client.nominate_new_admin(&admin);
    client.add_verifier(&service);

    let registered = client.try_register(
        &creator,
        &id,
        &0i128,
        &String::from_str(&env, "ipfs://propamt0"),
        &empty_tags(&env),
    );
    assert!(registered.is_err(), "zero amount must be rejected");

    assert_eq!(
        client.try_anchor_purchase_receipt(
            &service,
            &id,
            &buyer,
            &String::from_str(&env, "propamt0hash")
        ),
        Err(Ok(Error::ResourceNotFound)),
        "no receipt may be anchored against an unregistered resource"
    );
}

/// P5/P7: a duplicate anchor for the same (resource_id, buyer) pair is
/// rejected and the original anchor is preserved.
#[test]
#[ignore = "property test idea (#376): enable with proptest harness"]
fn prop_duplicate_anchor_preserves_original() {
    let (env, creator, client) = setup();
    let admin = Address::generate(&env);
    let service = Address::generate(&env);
    let buyer = Address::generate(&env);
    let id = String::from_str(&env, "propdup1");

    client.nominate_new_admin(&admin);
    client.add_verifier(&service);
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://propdup1"),
        &empty_tags(&env),
    );

    let original = String::from_str(&env, "propduporig");
    client.anchor_purchase_receipt(&service, &id, &buyer, &original);

    assert_eq!(
        client.try_anchor_purchase_receipt(
            &service,
            &id,
            &buyer,
            &String::from_str(&env, "propdupnew")
        ),
        Err(Ok(Error::DuplicateReceipt))
    );
    assert_eq!(client.get_purchase_receipt(&id, &buyer).receipt_hash, original);
}

/// P8/P10: anchors recorded at increasing ledger sequences keep their
/// original ledger values, and lookups are deterministic.
#[test]
#[ignore = "property test idea (#376): enable with proptest harness"]
fn prop_anchor_ledger_ordering_is_stable() {
    let (env, creator, client) = setup();
    let admin = Address::generate(&env);
    let service = Address::generate(&env);
    let buyer_a = Address::generate(&env);
    let buyer_b = Address::generate(&env);
    let id = String::from_str(&env, "propord1");

    client.nominate_new_admin(&admin);
    client.add_verifier(&service);
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://propord1"),
        &empty_tags(&env),
    );

    env.ledger().set_sequence_number(10);
    client.anchor_purchase_receipt(
        &service,
        &id,
        &buyer_a,
        &String::from_str(&env, "propordhasha"),
    );

    env.ledger().set_sequence_number(20);
    client.anchor_purchase_receipt(
        &service,
        &id,
        &buyer_b,
        &String::from_str(&env, "propordhashb"),
    );

    let anchor_a = client.get_purchase_receipt(&id, &buyer_a);
    let anchor_b = client.get_purchase_receipt(&id, &buyer_b);
    assert_eq!(anchor_a.ledger, 10);
    assert_eq!(anchor_b.ledger, 20);
    assert!(anchor_a.ledger < anchor_b.ledger);

    // Deterministic lookup: repeated reads return identical values.
    assert_eq!(client.get_purchase_receipt(&id, &buyer_a), anchor_a);
    assert_eq!(client.get_purchase_receipt(&id, &buyer_b), anchor_b);
}
