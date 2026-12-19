use super::*;
use soroban_sdk::testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke};
use soroban_sdk::{vec, Env, IntoVal, String};

fn setup() -> (Env, ApiRegistryClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(ApiRegistry, ());
    let client = ApiRegistryClient::new(&env, &id);
    let creator = Address::generate(&env);
    (env, client, creator)
}

fn s(env: &Env, v: &str) -> String {
    String::from_str(env, v)
}

#[test]
fn register_then_get_returns_price_and_creator() {
    let (env, client, creator) = setup();
    env.ledger().set_sequence_number(42);
    client.register(
        &creator,
        &s(&env, "weather1"),
        &5_000_000,
        &s(&env, "{}"),
        &vec![&env],
    );

    let r = client.get(&s(&env, "weather1"));
    assert_eq!(r.creator, creator);
    assert_eq!(r.price, 5_000_000);
    assert_eq!(r.created_at, 42);
    assert!(client.exists(&s(&env, "weather1")));
    assert_eq!(client.count(), 1);
}

#[test]
fn duplicate_and_invalid_registrations_are_rejected() {
    let (env, client, creator) = setup();
    let none = vec![&env];
    let meta = s(&env, "{}");
    client.register(&creator, &s(&env, "a1"), &1, &meta, &none);

    let reg = |id: &str, price: i128, meta: &String, tags: &Vec<String>| {
        client.try_register(&creator, &s(&env, id), &price, meta, tags)
    };
    assert_eq!(
        reg("a1", 1, &meta, &none),
        Err(Ok(Error::AlreadyRegistered))
    );
    assert_eq!(reg("b1", 0, &meta, &none), Err(Ok(Error::InvalidPrice)));
    assert_eq!(
        reg("b1", MAX_PRICE + 1, &meta, &none),
        Err(Ok(Error::PriceExceedsMax))
    );
    assert_eq!(
        reg("Bad-Id", 1, &meta, &none),
        Err(Ok(Error::InvalidResourceId))
    );
    assert_eq!(reg("admin", 1, &meta, &none), Err(Ok(Error::ReservedId)));
    assert_eq!(
        reg("b1", 1, &s(&env, ""), &none),
        Err(Ok(Error::EmptyMetadata))
    );
    let long = String::from_bytes(&env, &[b'x'; MAX_METADATA_LEN as usize + 1]);
    assert_eq!(reg("b1", 1, &long, &none), Err(Ok(Error::MetadataTooLong)));
    assert_eq!(
        reg("b1", 1, &meta, &vec![&env, s(&env, "tag")]),
        Err(Ok(Error::InvalidTag))
    );
    assert_eq!(client.count(), 1);
}

#[test]
fn set_price_updates_and_requires_the_creator() {
    let (env, client, creator) = setup();
    client.register(&creator, &s(&env, "a1"), &10, &s(&env, "{}"), &vec![&env]);
    env.ledger().set_sequence_number(100);
    client.set_price(&s(&env, "a1"), &20);
    // The creator, not the caller, authorised the change.
    assert_eq!(env.auths()[0].0, creator);

    let r = client.get(&s(&env, "a1"));
    assert_eq!(r.price, 20);
    assert_eq!(r.updated_at, 100);

    assert_eq!(
        client.try_set_price(&s(&env, "nope"), &5),
        Err(Ok(Error::NotFound))
    );
    assert_eq!(
        client.try_set_price(&s(&env, "a1"), &0),
        Err(Ok(Error::InvalidPrice))
    );
}

#[test]
fn get_unknown_id_is_not_found() {
    let (env, client, _) = setup();
    assert_eq!(
        client.try_get(&s(&env, "missing")),
        Err(Ok(Error::NotFound))
    );
    assert!(!client.exists(&s(&env, "missing")));
    assert_eq!(client.count(), 0);
}

#[test]
fn invalid_resource_ids_are_rejected() {
    let (env, client, creator) = setup();
    let none = vec![&env];
    let meta = s(&env, "{}");

    // Empty id.
    assert_eq!(
        client.try_register(&creator, &s(&env, ""), &1, &meta, &none),
        Err(Ok(Error::InvalidResourceId))
    );

    // Id longer than MAX_RESOURCE_ID_LEN.
    let too_long = String::from_bytes(&env, &[b'a'; MAX_RESOURCE_ID_LEN as usize + 1]);
    assert_eq!(
        client.try_register(&creator, &too_long, &1, &meta, &none),
        Err(Ok(Error::InvalidResourceId))
    );

    // Uppercase id.
    assert_eq!(
        client.try_register(&creator, &s(&env, "Weather1"), &1, &meta, &none),
        Err(Ok(Error::InvalidResourceId))
    );

    // Non-alphanumeric characters.
    assert_eq!(
        client.try_register(&creator, &s(&env, "a_b"), &1, &meta, &none),
        Err(Ok(Error::InvalidResourceId))
    );
    assert_eq!(
        client.try_register(&creator, &s(&env, "a.b"), &1, &meta, &none),
        Err(Ok(Error::InvalidResourceId))
    );
    assert_eq!(
        client.try_register(&creator, &s(&env, "a b"), &1, &meta, &none),
        Err(Ok(Error::InvalidResourceId))
    );

    // Every reserved id is rejected.
    for reserved in ["admin", "null", "registry", "api", "index", "root", "system"] {
        assert_eq!(
            client.try_register(&creator, &s(&env, reserved), &1, &meta, &none),
            Err(Ok(Error::ReservedId)),
            "expected reserved id rejection for {}",
            reserved
        );
    }

    assert_eq!(client.count(), 0);
}

#[test]
fn duplicate_registration_leaves_state_unchanged() {
    let (env, client, creator) = setup();
    let none = vec![&env];
    let meta = s(&env, "{}");
    env.ledger().set_sequence_number(10);
    client.register(&creator, &s(&env, "a1"), &100, &meta, &none);

    let before = client.get(&s(&env, "a1"));
    assert_eq!(client.count(), 1);

    env.ledger().set_sequence_number(50);
    assert_eq!(
        client.try_register(&creator, &s(&env, "a1"), &999, &s(&env, "{\"x\":1}"), &none),
        Err(Ok(Error::AlreadyRegistered))
    );

    let after = client.get(&s(&env, "a1"));
    assert_eq!(after.creator, before.creator);
    assert_eq!(after.price, before.price);
    assert_eq!(after.metadata, before.metadata);
    assert_eq!(after.created_at, before.created_at);
    assert_eq!(after.updated_at, before.updated_at);
    assert_eq!(client.count(), 1);
}

#[test]
fn register_requires_creator_auth() {
    let env = Env::default();
    let id = env.register(ApiRegistry, ());
    let client = ApiRegistryClient::new(&env, &id);
    let creator = Address::generate(&env);
    let none = vec![&env];
    let meta = s(&env, "{}");

    // No auths at all: register must fail.
    env.set_auths(&[]);
    assert!(client
        .try_register(&creator, &s(&env, "a1"), &1, &meta, &none)
        .is_err());
    assert_eq!(client.count(), 0);
    assert!(!client.exists(&s(&env, "a1")));

    // Auth from a different address: register must still fail.
    let other = Address::generate(&env);
    env.mock_auths(&[MockAuth {
        address: &other,
        invoke: &MockAuthInvoke {
            contract: &id,
            fn_name: "register",
            args: (creator.clone(), s(&env, "a1"), 1i128, meta.clone(), none.clone()).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(client
        .try_register(&creator, &s(&env, "a1"), &1, &meta, &none)
        .is_err());
    assert_eq!(client.count(), 0);
    assert!(!client.exists(&s(&env, "a1")));
}

#[test]
fn set_price_requires_creator_auth_and_leaves_state_unchanged() {
    let env = Env::default();
    let id = env.register(ApiRegistry, ());
    let client = ApiRegistryClient::new(&env, &id);
    let creator = Address::generate(&env);
    let none = vec![&env];
    let meta = s(&env, "{}");

    env.mock_all_auths();
    env.ledger().set_sequence_number(10);
    client.register(&creator, &s(&env, "a1"), &10, &meta, &none);
    let before = client.get(&s(&env, "a1"));

    // Missing auth: set_price must fail and leave state unchanged.
    env.set_auths(&[]);
    env.ledger().set_sequence_number(20);
    assert!(client.try_set_price(&s(&env, "a1"), &20).is_err());
    let after = client.get(&s(&env, "a1"));
    assert_eq!(after.price, before.price);
    assert_eq!(after.updated_at, before.updated_at);

    // Auth from a non-creator address: set_price must fail.
    let other = Address::generate(&env);
    env.mock_auths(&[MockAuth {
        address: &other,
        invoke: &MockAuthInvoke {
            contract: &id,
            fn_name: "set_price",
            args: (s(&env, "a1"), 20i128).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    env.ledger().set_sequence_number(30);
    assert!(client.try_set_price(&s(&env, "a1"), &20).is_err());
    let after = client.get(&s(&env, "a1"));
    assert_eq!(after.price, before.price);
    assert_eq!(after.updated_at, before.updated_at);
}

#[test]
fn set_price_same_price_is_noop_and_invalid_id_rejected() {
    let (env, client, creator) = setup();
    let none = vec![&env];
    let meta = s(&env, "{}");
    env.ledger().set_sequence_number(10);
    client.register(&creator, &s(&env, "a1"), &10, &meta, &none);
    let before = client.get(&s(&env, "a1"));

    env.ledger().set_sequence_number(40);
    client.set_price(&s(&env, "a1"), &10);
    let after = client.get(&s(&env, "a1"));
    assert_eq!(after.price, 10);
    assert_eq!(after.updated_at, before.updated_at);

    // Invalid id is rejected before any lookup.
    assert_eq!(
        client.try_set_price(&s(&env, "Bad-Id"), &20),
        Err(Ok(Error::InvalidResourceId))
    );
    assert_eq!(
        client.try_set_price(&s(&env, ""), &20),
        Err(Ok(Error::InvalidResourceId))
    );
}
