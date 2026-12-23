import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { Toast } from "./Toast.js";

// Issue #339: Toast render, fallback URL rendering and auto-dismiss timing.

describe("Toast (#339)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders the message with status semantics", () => {
    render(<Toast message="Copied to clipboard" onDismiss={() => {}} />);
    const toast = screen.getByRole("status");
    expect(toast.textContent).toContain("Copied to clipboard");
    expect(toast.getAttribute("aria-live")).toBe("polite");
  });

  it("auto-dismisses after the default duration", () => {
    const onDismiss = vi.fn();
    render(<Toast message="Saved" onDismiss={onDismiss} />);
    vi.advanceTimersByTime(2499);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("auto-dismisses after a custom duration", () => {
    const onDismiss = vi.fn();
    render(<Toast message="Saved" onDismiss={onDismiss} duration={1000} />);
    vi.advanceTimersByTime(1000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders the fallback URL and dismisses no earlier than 8s", () => {
    const onDismiss = vi.fn();
    render(
      <Toast
        message="Copied to clipboard"
        onDismiss={onDismiss}
        duration={2500}
        fallbackUrl="http://gw.test/api/api1"
      />,
    );
    const input = screen.getByLabelText("Resource URL") as HTMLInputElement;
    expect(input.value).toBe("http://gw.test/api/api1");
    expect(input.readOnly).toBe(true);
    vi.advanceTimersByTime(7999);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("does not dismiss while unmounted before the timer fires", () => {
    const onDismiss = vi.fn();
    const { unmount } = render(<Toast message="Saved" onDismiss={onDismiss} />);
    unmount();
    vi.advanceTimersByTime(5000);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("restarts the dismiss timer for a new message", () => {
    const onDismiss = vi.fn();
    const { rerender } = render(<Toast message="One" onDismiss={onDismiss} />);
    vi.advanceTimersByTime(1000);
    rerender(<Toast message="Two" onDismiss={onDismiss} />);
    vi.advanceTimersByTime(2499);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
