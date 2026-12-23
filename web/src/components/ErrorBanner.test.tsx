import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ErrorBanner } from "./ErrorBanner.js";
import { ApiError } from "../lib/apiErrors.js";

// Issue #342: ErrorBanner message variants and retry behaviour.

describe("ErrorBanner (#342)", () => {
  it("renders a plain string message as an alert", () => {
    render(<ErrorBanner message="Failed to load APIs" />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Failed to load APIs");
  });

  it("renders the retry button and fires onRetry when clicked", () => {
    const onRetry = vi.fn();
    render(<ErrorBanner message="Boom" onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("omits the retry button when no onRetry is given", () => {
    render(<ErrorBanner message="Boom" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("falls back to a user-facing message for unknown error values", () => {
    render(<ErrorBanner message={new Error("Network request failed")} />);
    expect(screen.getByRole("alert").textContent).toContain("Network request failed");
  });

  it("falls back to the default message for empty error values", () => {
    render(<ErrorBanner message={undefined} />);
    expect(screen.getByRole("alert").textContent).toContain("Something went wrong");
  });

  it("uses the HTTP status message for an ApiError carrying a status", () => {
    const err = new ApiError({ status: 429, message: "HTTP 429" });
    render(<ErrorBanner message={err} />);
    expect(screen.getByRole("alert").textContent).toContain("Too many requests");
  });

  it("renders an empty-string message as the default message", () => {
    render(<ErrorBanner message="" />);
    expect(screen.getByRole("alert").textContent).toContain("Something went wrong");
  });
});
