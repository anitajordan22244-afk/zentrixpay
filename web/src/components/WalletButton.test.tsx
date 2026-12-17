import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { WalletButton } from "./WalletButton.js";
import type { WalletState } from "../hooks/useWalletConnection.js";
import { WALLET_ERRORS } from "../hooks/useWalletConnection.js";

function state(overrides: Partial<WalletState> = {}): WalletState {
  return {
    status: "disconnected",
    address: null,
    error: null,
    connect: async () => {},
    disconnect: () => {},
    ...overrides,
  };
}

describe("WalletButton", () => {
  it("shows the connection error as an alert and links it to the button", () => {
    render(<WalletButton wallet={state({ status: "error", error: WALLET_ERRORS.locked })} />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(WALLET_ERRORS.locked);
    expect(screen.getByRole("button", { name: "Connect wallet" })).toHaveAttribute(
      "aria-describedby",
      "wallet-connect-error",
    );
  });
});
