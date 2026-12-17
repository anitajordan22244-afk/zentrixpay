import { useCallback, useEffect, useState } from "react";

export type WalletStatus = "restoring" | "disconnected" | "connected" | "error";

export interface WalletState {
  status: WalletStatus;
  address: string | null;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => void;
}

const STORAGE_KEY = "zentrixpay-wallet-address";

/** Network label shown when Freighter is on the wrong network. */
function expectedNetworkLabel(): string {
  const raw = (import.meta.env.VITE_STELLAR_NETWORK as string | undefined)?.trim().toLowerCase();
  if (raw === "public" || raw === "mainnet" || raw === "pubnet") return "Stellar Mainnet";
  return "Stellar Testnet";
}

/**
 * User-facing copy for wallet connection failures.
 *
 * Keep these strings in sync with the error reference in
 * `docs/wallet-connection-troubleshooting.md`.
 */
export const WALLET_ERRORS = {
  notInstalled:
    "Freighter wallet not found. Install the Freighter extension, reload this page, then try again.",
  locked:
    "Freighter is locked. Open the Freighter extension, enter your password to unlock it, then try again.",
  noPublicKey:
    "Freighter did not share your wallet address. Unlock the extension, approve the connection request, then try again.",
  rejected:
    'Freighter rejected the connection request. Click "Connect wallet" and approve the request to continue.',
  wrongNetwork: `Wrong network. Open Freighter and switch to ${expectedNetworkLabel()}, then try again.`,
  generic:
    "Could not connect to Freighter. Reload the page and try again, or check the browser console for details.",
} as const;

/** Turn a Freighter error object into a clear, actionable message. */
export function describeWalletError(error: unknown): string {
  let raw = "";
  if (error instanceof Error) {
    raw = error.message;
  } else if (error && typeof error === "object" && "message" in error) {
    raw = String((error as { message: unknown }).message ?? "");
  }
  const message = raw.trim();
  const lower = message.toLowerCase();

  if (/reject|declin|deny|denied|refus|cancel|dismiss|closed/.test(lower)) {
    return WALLET_ERRORS.rejected;
  }
  if (
    /wrong network|network mismatch|different network|switch.*network|network passphrase|unsupported network/.test(
      lower,
    )
  ) {
    return WALLET_ERRORS.wrongNetwork;
  }
  if (/lock|unlock/.test(lower)) {
    return WALLET_ERRORS.locked;
  }
  if (/not (installed|found)|no freighter|extension.*(missing|not)/.test(lower)) {
    return WALLET_ERRORS.notInstalled;
  }
  return message || WALLET_ERRORS.generic;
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

  // ── Restore on mount ──────────────────────────────────────────────────────
  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);

    if (!stored) {
      setStatus("disconnected");
      return;
    }

    // Validate the stored address is still live in Freighter
    async function restore() {
      try {
        const api = window.freighterApi;
        if (!api) {
          // Extension not installed — clear stale storage and stay disconnected
          localStorage.removeItem(STORAGE_KEY);
          setStatus("disconnected");
          return;
        }

        const connected = await api.isConnected();
        if (!connected) {
          localStorage.removeItem(STORAGE_KEY);
          setStatus("disconnected");
          return;
        }

        const liveAddress = await api.getPublicKey();
        if (liveAddress && liveAddress === stored) {
          // Same account — restore silently
          setAddress(liveAddress);
          setStatus("connected");
        } else {
          // Different account or empty — clear and let user reconnect
          localStorage.removeItem(STORAGE_KEY);
          setStatus("disconnected");
        }
      } catch {
        // Any Freighter error → fall back to disconnected, don't crash
        localStorage.removeItem(STORAGE_KEY);
        setStatus("disconnected");
      }
    }

    restore();
  }, []);

  // ── Connect ───────────────────────────────────────────────────────────────
  const connect = useCallback(async () => {
    setError(null);

    const api = window.freighterApi;
    if (!api) {
      setError(WALLET_ERRORS.notInstalled);
      setStatus("error");
      return;
    }

    try {
      const connected = await api.isConnected();
      if (!connected) {
        setError(WALLET_ERRORS.locked);
        setStatus("error");
        return;
      }

      const publicKey = await api.getPublicKey();
      if (!publicKey) {
        setError(WALLET_ERRORS.noPublicKey);
        setStatus("error");
        return;
      }

      localStorage.setItem(STORAGE_KEY, publicKey);
      setAddress(publicKey);
      setStatus("connected");
    } catch (err) {
      setError(describeWalletError(err));
      setStatus("error");
    }
  }, []);

  // ── Disconnect ────────────────────────────────────────────────────────────
  const disconnect = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setAddress(null);
    setStatus("disconnected");
    setError(null);
  }, []);

  return { status, address, error, connect, disconnect };
}
