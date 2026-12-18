// ─── Page-size and range boundaries for every list endpoint (#417) ───────────
//
// Every paginated read caps `limit` at LIST_PAGE_CAP and must handle a cursor
// at or past the end without panicking. These tests pin those boundaries for
// all variants (bare `Vec`, catalog-index `CatalogPage` and id-cursor
// `IdPage`) so a new variant or a refactor cannot silently drop the cap.

const BOUNDARY_TAG: &str = "bulk";

/// Registers `n` resources for one creator, all tagged `bulk`.
fn boundary_setup<'a>(n: u32) -> (Env, Address, VaultRegistryClient<'a>) {
    let (env, creator, client) = setup();
    // `n` sequential registrations exceed the test env's cumulative default
    // budget; production resets it per transaction.
    env.cost_estimate().budget().reset_unlimited();
    for i in 0..n {
        client.register(
            &creator,
            &String::from_str(&env, &format!("pb{:03}", i)),
            &100i128,
            &String::from_str(&env, "ipfs://m"),
            &tags(&env, &[BOUNDARY_TAG]),
        );
    }
    (env, creator, client)
}

/// Number of items each list endpoint returns for (cursor 0, `limit`).
fn page_lengths(
    env: &Env,
    creator: &Address,
    client: &VaultRegistryClient,
    limit: u32,
) -> std::vec::Vec<(&'static str, u32)> {
    let tag = String::from_str(env, BOUNDARY_TAG);
    std::vec![
        ("list", client.list(&0, &limit).len()),
        ("list_page", client.list_page(&0, &limit).items.len()),
        ("list_listed", client.list_listed(&0, &limit).len()),
        (
            "list_listed_page",
            client.list_listed_page(&0, &limit).items.len()
        ),
        (
            "list_by_creator",
            client.list_by_creator(creator, &0, &limit).len()
        ),
        (
            "list_by_creator_page",
            client
                .list_by_creator_page(creator, &IdCursor::Start, &limit)
                .items
                .len(),
        ),
        ("list_by_tag", client.list_by_tag(&tag, &0, &limit).len()),
        (
            "list_by_tag_page",
            client
                .list_by_tag_page(&tag, &IdCursor::Start, &limit)
                .items
                .len()
        ),
        (
            "list_by_dispute_status",
            client.list_by_dispute_status(&false, &0, &limit).len()
        ),
        (
            "list_by_dispute_status_page",
            client
                .list_by_dispute_status_page(&false, &0, &limit)
                .items
                .len(),
        ),
        (
            "list_by_verification_status",
            client
                .list_by_verification_status(&VerificationStatus::Pending, &0, &limit)
                .items
                .len(),
        ),
        (
            "list_by_state",
            client
                .list_by_state(&ResourceState::Listed, &0, &limit)
                .items
                .len()
        ),
    ]
}

#[test]
fn every_list_endpoint_caps_oversized_limits_at_list_page_cap() {
    let (env, creator, client) = boundary_setup(LIST_PAGE_CAP + 5);
    for limit in [LIST_PAGE_CAP + 1, LIST_PAGE_CAP * 10, u32::MAX] {
        for (name, len) in page_lengths(&env, &creator, &client, limit) {
            assert_eq!(len, LIST_PAGE_CAP, "{name} with limit {limit}");
        }
    }
}

#[test]
fn every_list_endpoint_honours_limits_at_and_below_the_cap() {
    let (env, creator, client) = boundary_setup(LIST_PAGE_CAP + 5);
    for limit in [1u32, LIST_PAGE_CAP - 1, LIST_PAGE_CAP] {
        for (name, len) in page_lengths(&env, &creator, &client, limit) {
            assert_eq!(len, limit, "{name} with limit {limit}");
        }
    }
}

#[test]
fn every_list_endpoint_returns_an_empty_page_for_limit_zero() {
    let (env, creator, client) = boundary_setup(3);
    for (name, len) in page_lengths(&env, &creator, &client, 0) {
        assert_eq!(len, 0, "{name} with limit 0");
    }
    // Catalog-index cursors do not advance on an empty request: the caller
    // gets its own cursor back, not a skip and not a false end-of-list.
    assert_eq!(client.list_page(&1, &0).next_cursor, Some(1));
    assert_eq!(client.list_listed_page(&1, &0).next_cursor, Some(1));
    // Id-cursor pages short-circuit a zero limit to `End` (current behaviour,
    // pinned here so a change to it is deliberate).
    let tag = String::from_str(&env, BOUNDARY_TAG);
    assert_eq!(
        client
            .list_by_creator_page(&creator, &IdCursor::Start, &0)
            .next_cursor,
        IdCursor::End
    );
    assert_eq!(
        client
            .list_by_tag_page(&tag, &IdCursor::Start, &0)
            .next_cursor,
        IdCursor::End
    );
}

#[test]
fn a_full_last_page_reports_end_of_list() {
    // Exactly one cap's worth: the first page is also the last.
    let (_env, _creator, client) = boundary_setup(LIST_PAGE_CAP);
    let page = client.list_page(&0, &u32::MAX);
    assert_eq!(page.items.len(), LIST_PAGE_CAP);
    assert_eq!(page.next_cursor, None);
}

#[test]
fn one_past_the_cap_spills_exactly_one_item_onto_a_second_page() {
    let (env, creator, client) = boundary_setup(LIST_PAGE_CAP + 1);
    let first = client.list_page(&0, &u32::MAX);
    assert_eq!(first.items.len(), LIST_PAGE_CAP);
    assert_eq!(first.next_cursor, Some(LIST_PAGE_CAP));
    let second = client.list_page(&LIST_PAGE_CAP, &u32::MAX);
    assert_eq!(second.items.len(), 1);
    assert_eq!(second.next_cursor, None);

    let first = client.list_by_creator_page(&creator, &IdCursor::Start, &u32::MAX);
    assert_eq!(first.items.len(), LIST_PAGE_CAP);
    let second = client.list_by_creator_page(&creator, &first.next_cursor, &u32::MAX);
    assert_eq!(second.items.len(), 1);
    assert_eq!(second.next_cursor, IdCursor::End);
    let _ = env;
}

#[test]
fn walking_with_the_maximum_page_size_visits_every_resource_once() {
    let n = LIST_PAGE_CAP * 2 + 5;
    let (env, creator, client) = boundary_setup(n);

    let mut seen = std::collections::BTreeSet::new();
    let mut cursor = Some(0u32);
    let mut pages = 0;
    while let Some(c) = cursor {
        let page = client.list_page(&c, &u32::MAX);
        for r in page.items.iter() {
            assert!(seen.insert(r.id.clone()), "list_page repeated a resource");
        }
        cursor = page.next_cursor;
        pages += 1;
    }
    assert_eq!((seen.len() as u32, pages), (n, 3));

    let mut seen = std::collections::BTreeSet::new();
    let mut cursor = IdCursor::Start;
    loop {
        let page = client.list_by_creator_page(&creator, &cursor, &u32::MAX);
        for r in page.items.iter() {
            assert!(
                seen.insert(r.id.clone()),
                "list_by_creator_page repeated a resource"
            );
        }
        if page.next_cursor == IdCursor::End {
            break;
        }
        cursor = page.next_cursor;
    }
    assert_eq!(seen.len() as u32, n);
    let _ = env;
}

#[test]
fn out_of_range_cursors_return_empty_pages_without_panicking() {
    let total = 5u32;
    let (env, creator, client) = boundary_setup(total);
    let tag = String::from_str(&env, BOUNDARY_TAG);
    for start in [total, total + 1, u32::MAX] {
        assert_eq!(
            client.list(&start, &LIST_PAGE_CAP).len(),
            0,
            "list from {start}"
        );
        let page = client.list_page(&start, &LIST_PAGE_CAP);
        assert_eq!(
            (page.items.len(), page.next_cursor),
            (0, None),
            "list_page from {start}"
        );
        assert_eq!(client.list_listed(&start, &LIST_PAGE_CAP).len(), 0);
        assert_eq!(
            client.list_listed_page(&start, &LIST_PAGE_CAP).next_cursor,
            None
        );
        assert_eq!(
            client
                .list_by_creator(&creator, &start, &LIST_PAGE_CAP)
                .len(),
            0
        );
        assert_eq!(client.list_by_tag(&tag, &start, &LIST_PAGE_CAP).len(), 0);
        assert_eq!(
            client
                .list_by_dispute_status(&false, &start, &LIST_PAGE_CAP)
                .len(),
            0
        );
        assert_eq!(
            client
                .list_by_dispute_status_page(&false, &start, &LIST_PAGE_CAP)
                .next_cursor,
            None
        );
        let page = client.list_by_verification_status(
            &VerificationStatus::Pending,
            &start,
            &LIST_PAGE_CAP,
        );
        assert_eq!((page.items.len(), page.next_cursor), (0, None));
        let page = client.list_by_state(&ResourceState::Listed, &start, &LIST_PAGE_CAP);
        assert_eq!((page.items.len(), page.next_cursor), (0, None));
    }
    // Passing End back into an id-cursor listing is an empty, terminal page.
    let page = client.list_by_creator_page(&creator, &IdCursor::End, &LIST_PAGE_CAP);
    assert_eq!((page.items.len(), page.next_cursor), (0, IdCursor::End));
    let page = client.list_by_tag_page(&tag, &IdCursor::End, &LIST_PAGE_CAP);
    assert_eq!((page.items.len(), page.next_cursor), (0, IdCursor::End));
}

#[test]
fn empty_catalog_and_unknown_index_keys_return_empty_pages() {
    let (env, creator, client) = setup();
    let stranger = Address::generate(&env);
    assert_eq!(
        client.list_page(&0, &u32::MAX),
        CatalogPage {
            items: Vec::new(&env),
            next_cursor: None
        }
    );
    assert_eq!(client.list_by_creator(&stranger, &0, &u32::MAX).len(), 0);
    let page = client.list_by_creator_page(&creator, &IdCursor::Start, &u32::MAX);
    assert_eq!((page.items.len(), page.next_cursor), (0, IdCursor::End));
    let page = client.list_by_tag_page(
        &String::from_str(&env, "nosuchtag"),
        &IdCursor::Start,
        &u32::MAX,
    );
    assert_eq!((page.items.len(), page.next_cursor), (0, IdCursor::End));
    let history = client.get_verifier_status_history(&stranger, &u32::MAX, &u32::MAX);
    assert_eq!((history.items.len(), history.next_cursor), (0, None));
}
