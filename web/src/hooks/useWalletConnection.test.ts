import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { describeWalletError, useWalletConnection, WALLET_ERRORS } from "./useWalletConnection.js";

function installFreighter(api: {
  isConnected: () => Promise<boolean>;
  getPublicKey: () => Promise<string>;
}) {
  window.freighterApi = {
    signTransaction: async () => "",
    ...api,
  };
}

beforeEach(() => {
  localStorage.clear();
  delete window.freighterApi;
});

describe("describeWalletError", () => {
  it("maps a rejected connection request", () => {
    expect(describeWalletError(new Error("User declined access"))).toBe(WALLET_ERRORS.rejected);
    expect(describeWalletError("User rejected the request")).toBe(WALLET_ERRORS.rejected);
  });

  it("maps a network mismatch", () => {
    expect(describeWalletError(new Error("Wrong network"))).toBe(WALLET_ERRORS.wrongNetwork);
    expect(describeWalletError({ message: "Network mismatch" })).toBe(WALLET_ERRORS.wrongNetwork);
  });

  it("maps a locked wallet", () => {
    expect(describeWalletError(new Error("Freighter is locked"))).toBe(WALLET_ERRORS.locked);
  });

  it("maps a missing extension", () => {
    expect(describeWalletError(new Error("Freighter is not installed"))).toBe(
      WALLET_ERRORS.notInstalled,
    );
  });

  it("keeps an unknown message and falls back when empty", () => {
    expect(describeWalletError(new Error("Unexpected wallet failure"))).toBe(
      "Unexpected wallet failure",
    );
    expect(describeWalletError({})).toBe(WALLET_ERRORS.generic);
  });
});

describe("useWalletConnection connect errors", () => {
  it("explains when Freighter is not installed", async () => {
    const { result } = renderHook(() => useWalletConnection());
    await waitFor(() => expect(result.current.status).toBe("disconnected"));

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.status).toBe("error");
    expect(result.current.error).toBe(WALLET_ERRORS.notInstalled);
  });

  it("explains when the wallet is locked", async () => {
    installFreighter({
      isConnected: async () => false,
      getPublicKey: async () => "",
    });
    const { result } = renderHook(() => useWalletConnection());
    await waitFor(() => expect(result.current.status).toBe("disconnected"));

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.status).toBe("error");
    expect(result.current.error).toBe(WALLET_ERRORS.locked);
  });

  it("explains when the user rejects the request", async () => {
    installFreighter({
      isConnected: async () => true,
      getPublicKey: async () => {
        throw new Error("User declined access");
      },
    });
    const { result } = renderHook(() => useWalletConnection());
    await waitFor(() => expect(result.current.status).toBe("disconnected"));

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.status).toBe("error");
    expect(result.current.error).toBe(WALLET_ERRORS.rejected);
  });

  it("explains when Freighter is on the wrong network", async () => {
    installFreighter({
      isConnected: async () => true,
      getPublicKey: async () => {
        throw new Error("Wrong network");
      },
    });
    const { result } = renderHook(() => useWalletConnection());
    await waitFor(() => expect(result.current.status).toBe("disconnected"));

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.status).toBe("error");
    expect(result.current.error).toBe(WALLET_ERRORS.wrongNetwork);
  });

  it("connects and stores the address on success", async () => {
    installFreighter({
      isConnected: async () => true,
      getPublicKey: async () => "GABC1234",
    });
    const { result } = renderHook(() => useWalletConnection());
    await waitFor(() => expect(result.current.status).toBe("disconnected"));

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.status).toBe("connected");
    expect(result.current.address).toBe("GABC1234");
    expect(result.current.error).toBeNull();
    expect(localStorage.getItem("zentrixpay-wallet-address")).toBe("GABC1234");
  });
});
