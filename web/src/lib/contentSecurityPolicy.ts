// Content-Security-Policy for the built web app (issue #213).
//
// The app renders provider-supplied names, descriptions and OpenAPI summaries,
// so a strict policy limits what an injected script could do. The policy is
// generated at build time so it can name the configured API and Sentry origins.
//
// Intentional deviations from a maximally strict CSP, and why:
//
//   - frame-ancestors is omitted. It is ignored when delivered via a <meta>
//     tag (only response headers honour it), so it must be set at the host /
//     reverse proxy instead. Listing it here would give a false sense of
//     protection.
//   - img-src allows `data:` and `https:`. Provider logos and OpenAPI
//     documentation images are frequently embedded as data URIs or served from
//     arbitrary HTTPS origins we cannot enumerate at build time. Scripts remain
//     same-origin only, so this does not widen the script attack surface.
//   - font-src allows `data:`. Bundled icon fonts / inlined font subsets are
//     emitted as data URIs by the build; no remote font origins are allowed.
//   - connect-src includes the Stellar Horizon and Soroban RPC hosts for both
//     networks (balance checks and contract reads), plus the configured API
//     origin and the Sentry ingest origin when set. These are the only origins
//     the app actually calls; everything else is blocked.
//
// Only origins the app actually calls are allowed:
//   - the ZentrixPay API (VITE_API_URL, or same origin when unset)
//   - Stellar Horizon and Soroban RPC for both networks (balance checks, contract reads)
//   - the Sentry ingest origin, when VITE_SENTRY_DSN is set

const STELLAR_HOSTS = [
  "https://horizon.stellar.org",
  "https://horizon-testnet.stellar.org",
  "https://soroban.stellar.org",
  "https://soroban-testnet.stellar.org",
];

/** Origin of an absolute URL, or null when it is missing or not a valid absolute URL. */
export function originOf(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}

/** Sentry DSNs look like https://<key>@<host>/<project>; the ingest host is the DSN origin. */
function sentryOrigin(dsn: string | undefined | null): string | null {
  return originOf(dsn);
}

export interface CspOptions {
  apiBase?: string;
  sentryDsn?: string;
}

/** The full policy string. Scripts are same-origin only: no inline script, no eval. */
export function buildContentSecurityPolicy(options: CspOptions = {}): string {
  const connect = new Set<string>(["'self'", ...STELLAR_HOSTS]);
  const api = originOf(options.apiBase);
  if (api) connect.add(api);
  const sentry = sentryOrigin(options.sentryDsn);
  if (sentry) connect.add(sentry);

  // Note: frame-ancestors is intentionally absent — it is ignored in <meta>
  // delivery and must be configured at the host (see header comment).
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'"]],
    ["style-src", ["'self'"]],
    // data: and https: are intentional: provider logos / OpenAPI images may be
    // data URIs or arbitrary HTTPS origins (see header comment).
    ["img-src", ["'self'", "data:", "https:"]],
    // data: is intentional: bundled/inlined fonts are emitted as data URIs.
    ["font-src", ["'self'", "data:"]],
    // connect-src: 'self' + Stellar hosts + configured API + Sentry ingest.
    ["connect-src", [...connect]],
    ["worker-src", ["'self'"]],
    ["manifest-src", ["'self'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
  ];
  return directives.map(([name, sources]) => `${name} ${sources.join(" ")}`).join("; ");
}
