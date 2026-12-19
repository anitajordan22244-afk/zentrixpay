# API Registry Contract

The `api-registry` contract maintains a registry of API resources, their creators, prices, and metadata. It is designed to be used alongside `vault-registry`, and its error codes are aligned with `vault-registry` for consistent client handling.

## Entrypoints

All entrypoints are exposed on the contract's public interface.

### `register`

```rust
pub fn register(
    env: Env,
    creator: Address,
    id: String,
    price: i128,
    metadata: String,
    tags: Vec<String>,
) -> Result<(), Error>
```

Registers a new API resource.

- **Authorization:** Requires `creator.require_auth()`.
- **Parameters:**
  - `creator: Address` — the owner of the resource; must authorize the call.
  - `id: String` — unique resource identifier (see [ID validation](#id-validation)).
  - `price: i128` — initial price; must be `>= 0` and `<= MAX_PRICE`.
  - `metadata: String` — resource metadata; must be non-empty and `<= MAX_METADATA_LEN` bytes.
  - `tags: Vec<String>` — must be empty for call compatibility with `vault-registry`.
- **Returns:** `Ok(())` on success, or an `Error`.
- **Errors:** `AlreadyRegistered`, `InvalidResourceId`, `ReservedId`, `InvalidPrice`, `PriceExceedsMax`, `EmptyMetadata`, `MetadataTooLong`, `InvalidTag`, `CountOverflow`.

### `set_price`

```rust
pub fn set_price(
    env: Env,
    updater: Address,
    id: String,
    new_price: i128,
) -> Result<(), Error>
```

Updates the price of an existing resource.

- **Authorization:** Requires authorization from the **stored creator** of the resource (the `creator` recorded at registration). The `updater` argument must match the stored creator and authorize the call.
- **Parameters:**
  - `updater: Address` — must be the stored creator of the resource.
  - `id: String` — identifier of an existing resource.
  - `new_price: i128` — new price; must be `>= 0` and `<= MAX_PRICE`.
- **Returns:** `Ok(())` on success, or an `Error`.
- **Errors:** `NotFound`, `InvalidPrice`, `PriceExceedsMax`.
- **Events:** Emits a `setprice` event (see [Events](#events)).

### `get`

```rust
pub fn get(env: Env, id: String) -> Result<Resource, Error>
```

Fetches a resource by ID.

- **Authorization:** None.
- **Returns:** The stored `Resource` struct, or `Error::NotFound`.

### `exists`

```rust
pub fn exists(env: Env, id: String) -> bool
```

Checks whether a resource with the given ID is registered.

- **Authorization:** None.
- **Returns:** `true` if the resource exists, `false` otherwise.

### `count`

```rust
pub fn count(env: Env) -> u64
```

Returns the total number of registered resources.

- **Authorization:** None.
- **Returns:** The current resource count.

## Storage Model

### Persistent storage

Resources are stored in **persistent** storage under the key:

```rust
DataKey::Resource(String) -> Resource
```

Reads and writes to resource entries bump the entry's TTL to keep active resources alive.

### Instance storage

The total resource count is stored in **instance** storage under:

```rust
DataKey::Count -> u64
```

### `Resource` struct

```rust
pub struct Resource {
    pub creator: Address,
    pub price: i128,
    pub metadata: String,
    pub tags: Vec<String>,
}
```

| Field      | Type           | Description                                  |
|------------|----------------|----------------------------------------------|
| `creator`  | `Address`      | Address that registered the resource         |
| `price`    | `i128`         | Current price of the resource                |
| `metadata` | `String`       | Metadata string (non-empty, length-bounded)  |
| `tags`     | `Vec<String>`  | Tags (must be empty for vault-registry compat) |

## Events

### `register`

Emitted when a resource is registered.

- **Topic:** `symbol_short!("register")`
- **Topics:** `(symbol_short!("register"), id)`
- **Payload:** `(creator, price)`

### `setprice`

Emitted when a resource price is updated.

- **Topic:** `symbol_short!("setprice")`
- **Payload:** `PriceUpdated { id, old_price, new_price, updater }`

```rust
pub struct PriceUpdated {
    pub id: String,
    pub old_price: i128,
    pub new_price: i128,
    pub updater: Address,
}
```

## Constants

| Constant             | Description                                        |
|----------------------|----------------------------------------------------|
| `MAX_PRICE`          | Maximum allowed price for a resource               |
| `MAX_RESOURCE_ID_LEN`| Maximum length of a resource ID (24)               |
| `MAX_METADATA_LEN`   | Maximum length of metadata in bytes                |

## Error Codes

Error codes match `vault-registry` so clients can share error handling.

| Error                | Code |
|----------------------|------|
| `AlreadyRegistered`  | 1    |
| `NotFound`           | 2    |
| `InvalidPrice`       | 3    |
| `MetadataTooLong`    | 4    |
| `InvalidTag`         | 5    |
| `InvalidResourceId`  | 11   |
| `EmptyMetadata`      | 13   |
| `ReservedId`         | 16   |
| `PriceExceedsMax`    | 17   |
| `CountOverflow`      | 36   |

## ID Validation

Resource IDs must satisfy:

- Length between **1 and 24** characters (`MAX_RESOURCE_ID_LEN`).
- Only **lowercase ASCII letters** (`a-z`) and **digits** (`0-9`).
- Must not be a reserved ID: `admin`, `null`, `registry`, `api`, `index`, `root`, `system`.

Violations return `InvalidResourceId` (or `ReservedId` for reserved IDs).

## Tags Compatibility

`tags` must be an **empty vector** when calling `register`. This preserves call compatibility with `vault-registry`. Non-empty tags return `InvalidTag`.

## Usage Examples

### Stellar CLI

Register a resource:

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source <CREATOR_SECRET> \
  -- register \
  --creator <CREATOR_ADDRESS> \
  --id "my-api" \
  --price 1000 \
  --metadata "My API resource" \
  --tags '[]'
```

Update a price:

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source <CREATOR_SECRET> \
  -- set_price \
  --updater <CREATOR_ADDRESS> \
  --id "my-api" \
  --new_price 2000
```

Query a resource:

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  -- get \
  --id "my-api"
```

Check existence and count:

```bash
stellar contract invoke --id <CONTRACT_ID> -- exists --id "my-api"
stellar contract invoke --id <CONTRACT_ID> -- count
```

### Rust Client

```rust
use soroban_sdk::{Address, Env, String, Vec};

// Register
client.register(
    &creator,
    &String::from_str(&env, "my-api"),
    &1000,
    &String::from_str(&env, "My API resource"),
    &Vec::new(&env),
)?;

// Update price (must be called by the stored creator)
client.set_price(&creator, &String::from_str(&env, "my-api"), &2000)?;

// Query
let resource = client.get(&String::from_str(&env, "my-api"))?;
let exists = client.exists(&String::from_str(&env, "my-api"));
let total = client.count();