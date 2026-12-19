import { useCallback, useEffect, useState } from "react";

export type WalletStatus = "restoring" | "disconnected" | "connected" | "error";

export interface WalletState {
  status: WalletStatus;
  address: string | null;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => void;
  /** Re-run the connection attempt after an error (e.g. wallet was locked). */
  retry: () => Promise<void>;
}

const STORAGE_KEY = "zentrixpay-wallet-address";
const POLL_INTERVAL_MS = 5000;

/** Human-readable messages for the common Freighter failure modes. */
const MESSAGES = {
  missing:
    "Freighter wallet not found. Please install the Freighter browser extension and refresh the page.",
  locked:
    "Freighter is locked. Open the extension, unlock your wallet, then try again.",
  rejected:
    "Connection request was rejected in Freighter. Approve the request to continue.",
  noKey: "Could not retrieve your public key from Freighter. Unlock the wallet and try again.",
  networkChanged:
    "Your Freighter network changed. Reconnect to continue using the selected network.",
  generic: "Failed to connect wallet. Please try again.",
} as const;

type FreighterApi = NonNullable<typeof window.freighterApi>;

/** Classify an unknown Freighter error into a user-facing message. */
function describeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const lower = raw.toLowerCase();

  if (lower.includes("reject") || lower.includes("denied") || lower.includes("declined")) {
    return MESSAGES.rejected;
  }
  if (lower.includes("lock") || lower.includes("unlock")) {
    return MESSAGES.locked;
  }
  if (lower.includes("network")) {
    return MESSAGES.networkChanged;
  }
  return raw || MESSAGES.generic;
}

/** Best-effort read of the active Freighter network, if the API exposes it. */
async function readNetwork(api: FreighterApi): Promise<string | null> {
  try {
    const maybe = api as unknown as { getNetwork?: () => Promise<string> };
    if (typeof maybe.getNetwork === "function") {
      const net = await maybe.getNetwork();
      return net ?? null;
    }
  } catch {
    // Network introspection is optional — ignore failures.
  }
  return null;
}

/**
 * Manages Freighter wallet connection with localStorage persistence.
 *
 * On mount it reads any previously stored address and re-validates it with
 * Freighter (isConnected + getPublicKey). If Freighter confirms the same
 * address the session is silently restored; if not the stored value is
 * cleared and the user sees the "Connect wallet" button.
 *
 * The address is written to localStorage on connect and removed on disconnect,
 * so it survives page reloads without requiring the user to re-approve.
 */
export function useWalletConnection(): WalletState {
  const [status, setStatus] = useState<WalletStatus>("restoring");
  const [address, setAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [network, setNetwork] = useState<string | null>(null);

  // ── Restore on mount ──────────────────────────────────────────────────────
  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);

    if (!stored) {
      setStatus("disconnected");
      return;
    }

    let cancelled = false;

    // Validate the stored address is still live in Freighter
    async function restore() {
      try {
        const api = window.freighterApi;
        if (!api) {
          // Extension not installed — clear stale storage and stay disconnected
          localStorage.removeItem(STORAGE_KEY);
          if (!cancelled) setStatus("disconnected");
          return;
        }

        const connected = await api.isConnected();
        if (!connected) {
          // Wallet locked or extension unavailable — keep storage so the user
          // can unlock and retry without losing their session.
          if (!cancelled) {
            setError(MESSAGES.locked);
            setStatus("disconnected");
          }
          return;
        }

        const liveAddress = await api.getPublicKey();
        if (liveAddress && liveAddress === stored) {
          // Same account — restore silently
          const net = await readNetwork(api);
          if (!cancelled) {
            setAddress(liveAddress);
            setNetwork(net);
            setError(null);
            setStatus("connected");
          }
        } else {
          // Different account or empty — clear and let user reconnect
          localStorage.removeItem(STORAGE_KEY);
          if (!cancelled) setStatus("disconnected");
        }
      } catch (err) {
        // Any Freighter error → fall back to disconnected, don't crash
        localStorage.removeItem(STORAGE_KEY);
        if (!cancelled) {
          setError(describeError(err));
          setStatus("disconnected");
        }
      }
    }

    restore();

    return () => {
      cancelled = true;
    };
  }, []);

  // ── Watch for mid-session changes (lock, account switch, network change) ──
  useEffect(() => {
    if (status !== "connected" || !address) return;

    let cancelled = false;

    async function check() {
      const api = window.freighterApi;
      if (!api) {
        if (cancelled) return;
        localStorage.removeItem(STORAGE_KEY);
        setAddress(null);
        setNetwork(null);
        setError(MESSAGES.missing);
        setStatus("disconnected");
        return;
      }

      try {
        const connected = await api.isConnected();
        if (!connected) {
          // Wallet locked mid-session — keep storage so unlock + retry works.
          if (cancelled) return;
          setError(MESSAGES.locked);
          setStatus("disconnected");
          return;
        }

        const liveAddress = await api.getPublicKey();
        if (liveAddress !== address) {
          if (cancelled) return;
          localStorage.removeItem(STORAGE_KEY);
          setAddress(null);
          setNetwork(null);
          setError("Your Freighter account changed. Please reconnect.");
          setStatus("disconnected");
          return;
        }

        const liveNetwork = await readNetwork(api);
        if (liveNetwork && network && liveNetwork !== network) {
          if (cancelled) return;
          setNetwork(liveNetwork);
          setError(MESSAGES.networkChanged);
          setStatus("error");
        }
      } catch (err) {
        if (cancelled) return;
        setError(describeError(err));
        setStatus("error");
      }
    }

    const timer = window.setInterval(check, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [status, address, network]);

  // ── Connect ───────────────────────────────────────────────────────────────
  const connect = useCallback(async () => {
    setError(null);

    const api = window.freighterApi;
    if (!api) {
      setError(MESSAGES.missing);
      setStatus("error");
      return;
    }

    try {
      const connected = await api.isConnected();
      if (!connected) {
        setError(MESSAGES.locked);
        setStatus("error");
        return;
      }

      const publicKey = await api.getPublicKey();
      if (!publicKey) {
        setError(MESSAGES.noKey);
        setStatus("error");
        return;
      }

      const net = await readNetwork(api);
      localStorage.setItem(STORAGE_KEY, publicKey);
      setAddress(publicKey);
      setNetwork(net);
      setStatus("connected");
    } catch (err) {
      setError(describeError(err));
      setStatus("error");
    }
  }, []);

  // ── Retry ─────────────────────────────────────────────────────────────────
  const retry = useCallback(async () => {
    setStatus("restoring");
    await connect();
  }, [connect]);

  // ── Disconnect ────────────────────────────────────────────────────────────
  const disconnect = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setAddress(null);
    setNetwork(null);
    setStatus("disconnected");
    setError(null);
  }, []);

  return { status, address, error, connect, disconnect, retry };
}
