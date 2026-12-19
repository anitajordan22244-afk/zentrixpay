# Component Documentation

This document describes the props, state, callbacks, and key UI states for the core components in the web application: `ApiCatalog`, `TryItModal`, and `ProviderDashboard`.

> **Decision note:** For issue #347 we chose **Markdown documentation** over introducing Storybook. Rationale:
> - The three components are tightly coupled to application state (routing, API fetching, auth) and would require significant mocking infrastructure to render in isolation.
> - Storybook would add a non-trivial dependency and build/maintenance overhead for a small team.
> - Markdown docs live next to the code, are easy to review in PRs, and cover the props/states contributors actually need.
> - If the component library grows, we can revisit Storybook later; these docs provide a clear starting point.

---

## `ApiCatalog`

Displays the catalog of available APIs, with search/filtering and navigation into individual API details.

### Props

| Prop | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `apis` | `ApiSummary[]` | Yes | — | List of API summaries to render. Each item includes `id`, `name`, `description`, `category`, and `status`. |
| `categories` | `string[]` | No | `[]` | Category filter options shown in the filter control. |
| `initialCategory` | `string \| null` | No | `null` | Category selected on first render. |
| `initialQuery` | `string` | No | `""` | Initial value of the search input. |
| `loading` | `boolean` | No | `false` | Shows a loading state instead of the list. |
| `error` | `string \| null` | No | `null` | Error message to display when fetching fails. |
| `onSelectApi` | `(apiId: string) => void` | No | — | Called when a user selects an API card. |
| `onFilterChange` | `(filters: { query: string; category: string \| null }) => void` | No | — | Called when search text or category changes. |
| `onRetry` | `() => void` | No | — | Called when the user clicks "Retry" in the error state. |

### Internal state

| State | Type | Description |
| --- | --- | --- |
| `query` | `string` | Current search input value (initialized from `initialQuery`). |
| `selectedCategory` | `string \| null` | Active category filter (initialized from `initialCategory`). |
| `viewMode` | `"grid" \| "list"` | Layout toggle for the catalog. |

### Key states

- **Loading** — `loading === true`: renders skeleton cards; filters remain visible but disabled.
- **Error** — `error !== null`: renders an inline error panel with a "Retry" button wired to `onRetry`.
- **Empty** — no APIs match the current query/category: renders an empty-state message with a "Clear filters" action.
- **Populated** — renders the filtered list/grid of API cards.

### Callbacks

- `onSelectApi(apiId)` — fired on card click or keyboard activation (Enter/Space).
- `onFilterChange({ query, category })` — fired (debounced) whenever the search input or category selection changes.
- `onRetry()` — fired from the error state's retry button.

---

## `TryItModal`

A modal that lets users send a test request to an API endpoint and inspect the response.

### Props

| Prop | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `open` | `boolean` | Yes | — | Controls modal visibility. |
| `apiId` | `string` | Yes | — | Identifier of the API being tested. |
| `endpoint` | `EndpointSpec` | Yes | — | Endpoint metadata: `method`, `path`, `params`, `headers`, `bodySchema`. |
| `initialValues` | `Record<string, string>` | No | `{}` | Pre-filled request values (path params, query params, headers, body). |
| `onClose` | `() => void` | Yes | — | Called when the modal is dismissed (close button, Escape, backdrop click). |
| `onSend` | `(request: TryItRequest) => Promise<TryItResponse>` | Yes | — | Executes the request and resolves with the response. |
| `onCopyCurl` | `(curl: string) => void` | No | — | Called when the user copies the generated cURL command. |

### Internal state

| State | Type | Description |
| --- | --- | --- |
| `values` | `Record<string, string>` | Current request input values. |
| `requestState` | `"idle" \| "sending" \| "success" \| "error"` | Lifecycle of the current request. |
| `response` | `TryItResponse \| null` | Last successful response (`status`, `headers`, `body`, `durationMs`). |
| `requestError` | `string \| null` | Error message when the request fails. |
| `activeTab` | `"request" \| "response"` | Which pane is visible on small screens. |

### Key states

- **Idle** — form is editable; "Send" button enabled.
- **Sending** — inputs and "Send" disabled; spinner shown; request can be cancelled.
- **Success** — response pane shows status code, headers, body (pretty-printed JSON when applicable), and duration.
- **Error** — response pane shows the error message and a "Retry" action; form values are preserved.
- **Validation error** — required fields missing: inline field errors; "Send" disabled until resolved.

### Callbacks

- `onClose()` — fired on close button, Escape key, or backdrop click. Not fired while `requestState === "sending"` unless the user confirms.
- `onSend(request)` — fired on "Send"; `request` contains `method`, `path`, `params`, `headers`, and `body`.
- `onCopyCurl(curl)` — fired after the generated cURL command is copied to the clipboard.

---

## `ProviderDashboard`

Overview of a provider's APIs, usage metrics, and status.

### Props

| Prop | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `providerId` | `string` | Yes | — | Identifier of the provider. |
| `provider` | `Provider \| null` | Yes | — | Provider profile (`name`, `description`, `contact`, `status`). |
| `apis` | `ApiSummary[]` | Yes | — | APIs owned by the provider. |
| `metrics` | `ProviderMetrics \| null` | No | `null` | Usage metrics (`totalRequests`, `errorRate`, `avgLatencyMs`, `period`). |
| `loading` | `boolean` | No | `false` | Shows loading skeletons for profile, metrics, and API list. |
| `error` | `string \| null` | No | `null` | Error message when provider data fails to load. |
| `onSelectApi` | `(apiId: string) => void` | No | — | Called when a user selects an API from the list. |
| `onRefresh` | `() => void` | No | — | Called when the user triggers a manual refresh. |
| `onEditProvider` | `() => void` | No | — | Called when the user clicks "Edit provider". |

### Internal state

| State | Type | Description |
| --- | --- | --- |
| `metricsRange` | `"24h" \| "7d" \| "30d"` | Selected time range for metrics. |
| `sortBy` | `"name" \| "status" \| "requests"` | Sort order for the API list. |

### Key states

- **Loading** — `loading === true`: skeleton placeholders for header, metric cards, and API list.
- **Error** — `error !== null`: full-panel error with a "Retry" button wired to `onRefresh`.
- **Empty** — provider has no APIs: empty-state message with guidance to add an API.
- **Populated** — renders provider header, metric cards, and sortable API list.
- **No metrics** — `metrics === null`: metric cards show a "No data for this period" placeholder.

### Callbacks

- `onSelectApi(apiId)` — fired on API row click or keyboard activation.
- `onRefresh()` — fired from the refresh button and the error-state retry button.
- `onEditProvider()` — fired from the "Edit provider" action in the header.

---

## Contributing

When adding or changing props, state, callbacks, or key states in any of these components, update the corresponding section in this file in the same PR.