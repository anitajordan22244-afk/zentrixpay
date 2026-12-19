// ─── Lifecycle transition event payload regression tests ─────────────────────
//
// Verifies exact event payloads for lifecycle state transitions.
//
// In Soroban SDK 22, `env.events().all()` returns only the events emitted
// by the **most recent contract invocation**. Tests check events immediately
// after the lifecycle transition call.

/// Verify that `set_listed(false)` emits `setlisted` event with exact payload
/// `(true, false)` reflecting the Listed → Delisted transition.
#[test]
fn lifecycle_event_set_listed_delist_payload() {
    let (env, creator, client) = setup();
    let id = String::from_str(&env, "lifecev1");
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://m"),
        &empty_tags(&env),
    );

    // Delist: Listed → Delisted
    client.set_listed(&id, &false);

    // Verify exact event
    let events = env.events().all();
    assert_eq!(events.len(), 1);
    let (contract_id, topics, data) = events.get(0).unwrap();
    assert_eq!(contract_id, client.address);

    // Verify topic structure
    let event_name: Symbol = topics.get(0).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_name, symbol_short!("setlisted"));
    let event_id: String = topics.get(1).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_id, id);

    // Verify exact payload: (old_listed, new_listed)
    let payload: (bool, bool) = data.try_into_val(&env).unwrap();
    assert!(payload.0, "old_listed must be true (was Listed)");
    assert!(!payload.1, "new_listed must be false (now Delisted)");
}

/// Verify that `set_listed(true)` emits `setlisted` event with exact payload
/// `(false, true)` reflecting the Delisted → Listed transition.
#[test]
fn lifecycle_event_set_listed_relist_payload() {
    let (env, creator, client) = setup();
    let id = String::from_str(&env, "lifecev2");
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://m"),
        &empty_tags(&env),
    );

    // Delist first
    client.set_listed(&id, &false);

    // Relist: Delisted → Listed
    client.set_listed(&id, &true);

    // Verify exact event
    let events = env.events().all();
    assert_eq!(events.len(), 1);
    let (contract_id, topics, data) = events.get(0).unwrap();
    assert_eq!(contract_id, client.address);

    // Verify topic structure
    let event_name: Symbol = topics.get(0).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_name, symbol_short!("setlisted"));
    let event_id: String = topics.get(1).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_id, id);

    // Verify exact payload: (old_listed, new_listed)
    let payload: (bool, bool) = data.try_into_val(&env).unwrap();
    assert!(!payload.0, "old_listed must be false (was Delisted)");
    assert!(payload.1, "new_listed must be true (now Listed)");
}

/// Verify that `register` emits the documented registration event with the
/// correct topics and payload.
#[test]
fn lifecycle_event_register_payload() {
    let (env, creator, client) = setup();
    let id = String::from_str(&env, "lifecev3");
    let price = 250i128;
    let metadata = String::from_str(&env, "ipfs://meta");

    client.register(&creator, &id, &price, &metadata, &empty_tags(&env));

    let events = env.events().all();
    assert_eq!(events.len(), 1);
    let (contract_id, topics, data) = events.get(0).unwrap();
    assert_eq!(contract_id, client.address);

    // Topic structure: (event_name, id)
    let event_name: Symbol = topics.get(0).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_name, symbol_short!("register"));
    let event_id: String = topics.get(1).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_id, id);

    // Payload: (creator, price, metadata)
    let payload: (Address, i128, String) = data.try_into_val(&env).unwrap();
    assert_eq!(payload.0, creator);
    assert_eq!(payload.1, price);
    assert_eq!(payload.2, metadata);
}

/// Verify that `transfer_ownership` emits the documented ownership transfer
/// event with correct topics and payload.
#[test]
fn lifecycle_event_transfer_ownership_payload() {
    let (env, creator, client) = setup();
    let id = String::from_str(&env, "lifecev4");
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://m"),
        &empty_tags(&env),
    );

    let new_owner = Address::generate(&env);
    client.transfer_ownership(&id, &new_owner);

    let events = env.events().all();
    assert_eq!(events.len(), 1);
    let (contract_id, topics, data) = events.get(0).unwrap();
    assert_eq!(contract_id, client.address);

    let event_name: Symbol = topics.get(0).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_name, symbol_short!("transfer"));
    let event_id: String = topics.get(1).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_id, id);

    // Payload: (old_owner, new_owner)
    let payload: (Address, Address) = data.try_into_val(&env).unwrap();
    assert_eq!(payload.0, creator);
    assert_eq!(payload.1, new_owner);
}

/// Verify that `tombstone` emits the documented tombstone event with correct
/// topics and payload.
#[test]
fn lifecycle_event_tombstone_payload() {
    let (env, creator, client) = setup();
    let id = String::from_str(&env, "lifecev5");
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://m"),
        &empty_tags(&env),
    );

    client.tombstone(&id);

    let events = env.events().all();
    assert_eq!(events.len(), 1);
    let (contract_id, topics, data) = events.get(0).unwrap();
    assert_eq!(contract_id, client.address);

    let event_name: Symbol = topics.get(0).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_name, symbol_short!("tombstone"));
    let event_id: String = topics.get(1).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_id, id);

    // Payload: (owner,)
    let payload: (Address,) = data.try_into_val(&env).unwrap();
    assert_eq!(payload.0, creator);
}

/// Verify that `pause` emits the documented pause event with correct topics
/// and payload.
#[test]
fn lifecycle_event_pause_payload() {
    let (env, creator, client) = setup();
    let id = String::from_str(&env, "lifecev6");
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://m"),
        &empty_tags(&env),
    );

    client.pause(&id);

    let events = env.events().all();
    assert_eq!(events.len(), 1);
    let (contract_id, topics, data) = events.get(0).unwrap();
    assert_eq!(contract_id, client.address);

    let event_name: Symbol = topics.get(0).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_name, symbol_short!("pause"));
    let event_id: String = topics.get(1).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_id, id);

    // Payload: (owner,)
    let payload: (Address,) = data.try_into_val(&env).unwrap();
    assert_eq!(payload.0, creator);
}

/// Verify that `unpause` emits the documented unpause event with correct
/// topics and payload.
#[test]
fn lifecycle_event_unpause_payload() {
    let (env, creator, client) = setup();
    let id = String::from_str(&env, "lifecev7");
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://m"),
        &empty_tags(&env),
    );
    client.pause(&id);

    client.unpause(&id);

    let events = env.events().all();
    assert_eq!(events.len(), 1);
    let (contract_id, topics, data) = events.get(0).unwrap();
    assert_eq!(contract_id, client.address);

    let event_name: Symbol = topics.get(0).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_name, symbol_short!("unpause"));
    let event_id: String = topics.get(1).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_id, id);

    // Payload: (owner,)
    let payload: (Address,) = data.try_into_val(&env).unwrap();
    assert_eq!(payload.0, creator);
}

/// Verify that `update_price` emits the documented price update event with
/// correct topics and payload.
#[test]
fn lifecycle_event_update_price_payload() {
    let (env, creator, client) = setup();
    let id = String::from_str(&env, "lifecev8");
    client.register(
        &creator,
        &id,
        &100i128,
        &String::from_str(&env, "ipfs://m"),
        &empty_tags(&env),
    );

    client.update_price(&id, &500i128);

    let events = env.events().all();
    assert_eq!(events.len(), 1);
    let (contract_id, topics, data) = events.get(0).unwrap();
    assert_eq!(contract_id, client.address);

    let event_name: Symbol = topics.get(0).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_name, symbol_short!("price"));
    let event_id: String = topics.get(1).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_id, id);

    // Payload: (old_price, new_price)
    let payload: (i128, i128) = data.try_into_val(&env).unwrap();
    assert_eq!(payload.0, 100i128);
    assert_eq!(payload.1, 500i128);
}

/// Verify that `update_metadata` emits the documented metadata update event
/// with correct topics and payload.
#[test]
fn lifecycle_event_update_metadata_payload() {
    let (env, creator, client) = setup();
    let id = String::from_str(&env, "lifecev9");
    let old_meta = String::from_str(&env, "ipfs://old");
    let new_meta = String::from_str(&env, "ipfs://new");
    client.register(&creator, &id, &100i128, &old_meta, &empty_tags(&env));

    client.update_metadata(&id, &new_meta);

    let events = env.events().all();
    assert_eq!(events.len(), 1);
    let (contract_id, topics, data) = events.get(0).unwrap();
    assert_eq!(contract_id, client.address);

    let event_name: Symbol = topics.get(0).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_name, symbol_short!("metadata"));
    let event_id: String = topics.get(1).unwrap().try_into_val(&env).unwrap();
    assert_eq!(event_id, id);

    // Payload: (old_metadata, new_metadata)
    let payload: (String, String) = data.try_into_val(&env).unwrap();
    assert_eq!(payload.0, old_meta);
    assert_eq!(payload.1, new_meta);
}
