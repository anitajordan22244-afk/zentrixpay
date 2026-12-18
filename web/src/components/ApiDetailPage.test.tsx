import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ApiDetailPage } from "./ApiDetailPage.js";
import { fetchApiById } from "../api/apis.js";
import type { PublicApi } from "../api/apis.js";

vi.mock("../api/apis.js", async () => {
  const actual = await vi.importActual<typeof import("../api/apis.js")>("../api/apis.js");
  return {
    ...actual,
    fetchApiById: vi.fn(),
  };
});

vi.mock("../lib/x402Call.js", () => ({
  callUrl: (_base: string, path: string, query: string) =>
    `http://gw.test/api/api1${path}${query ? `?${query}` : ""}`,
  callPaidApi: vi.fn(),
}));

const weather: PublicApi = {
  id: "api1",
  name: "Weather API",
  description: "Forecasts for any city",
  price: "0.01",
  priceRules: [],
  currency: "USDC",
  walletAddress: "GPROVIDER",
  allowedMethods: ["GET", "POST"],
  tags: ["weather", "geo"],
  healthy: true,
  proxyUrl: "http://gw.test/api/api1",
  openapiUrl: null,
  onchain: { registered: false, contractId: "", txHash: null },
  createdAt: "2026-10-01T00:00:00Z",
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/apis/:id" element={<ApiDetailPage />} />
        <Route path="/" element={<div>Home</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(fetchApiById).mockReset();
});

describe("ApiDetailPage", () => {
  it("renders the API name, price and methods on success", async () => {
    vi.mocked(fetchApiById).mockResolvedValue(weather);
    renderAt("/apis/api1");

    expect(await screen.findByText("Weather API")).toBeInTheDocument();
    expect(screen.getByText(/0\.01.*USDC/)).toBeInTheDocument();
    expect(screen.getByText("GET")).toBeInTheDocument();
    expect(screen.getByText("POST")).toBeInTheDocument();
  });

  it("renders the description and tags", async () => {
    vi.mocked(fetchApiById).mockResolvedValue(weather);
    renderAt("/apis/api1");

    expect(await screen.findByText("Forecasts for any city")).toBeInTheDocument();
    expect(screen.getByText("#weather")).toBeInTheDocument();
    expect(screen.getByText("#geo")).toBeInTheDocument();
  });

  it("shows the proxy URL", async () => {
    vi.mocked(fetchApiById).mockResolvedValue(weather);
    renderAt("/apis/api1");

    expect(await screen.findByText("http://gw.test/api/api1")).toBeInTheDocument();
  });

  it("shows a not-found message when the API does not exist", async () => {
    vi.mocked(fetchApiById).mockRejectedValue(new Error("Not Found"));
    renderAt("/apis/unknown-id");

    expect(await screen.findByText(/API not found/i)).toBeInTheDocument();
  });

  it("opens the try-it modal when Try it is clicked", async () => {
    vi.mocked(fetchApiById).mockResolvedValue(weather);
    renderAt("/apis/api1");

    await userEvent.click(await screen.findByRole("button", { name: /try it/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("has a back link to the catalog", async () => {
    vi.mocked(fetchApiById).mockResolvedValue(weather);
    renderAt("/apis/api1");

    await screen.findByText("Weather API");
    const backLink = screen.getByRole("link", { name: /back to catalog/i });
    expect(backLink).toHaveAttribute("href", "/");
  });

  it("calls fetchApiById with the id from the URL", async () => {
    vi.mocked(fetchApiById).mockResolvedValue(weather);
    renderAt("/apis/api1");

    await screen.findByText("Weather API");
    expect(fetchApiById).toHaveBeenCalledWith("api1", expect.anything());
  });

  it("shows the loading skeleton while the API is being fetched", async () => {
    vi.mocked(fetchApiById).mockReturnValue(new Promise<PublicApi>(() => {}));
    renderAt("/apis/api1");

    const loading = screen.getByLabelText("Loading…");
    expect(loading).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("heading", { name: "Weather API" })).not.toBeInTheDocument();
    expect(screen.queryByText(/API not found/i)).not.toBeInTheDocument();
  });

  it("replaces the loading skeleton with the API once it loads", async () => {
    vi.mocked(fetchApiById).mockResolvedValue(weather);
    renderAt("/apis/api1");

    expect(await screen.findByRole("heading", { name: "Weather API" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Loading…")).not.toBeInTheDocument();
  });

  it("shows the server error message when the fetch fails", async () => {
    vi.mocked(fetchApiById).mockRejectedValue(new Error("Upstream unavailable"));
    renderAt("/apis/api1");

    expect(await screen.findByText("Upstream unavailable")).toBeInTheDocument();
    expect(screen.queryByLabelText("Loading…")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try it/i })).not.toBeInTheDocument();
  });

  it("falls back to a generic error message for non-Error rejections", async () => {
    vi.mocked(fetchApiById).mockRejectedValue("boom");
    renderAt("/apis/api1");

    expect(
      await screen.findByText("An unexpected error occurred. Please try again."),
    ).toBeInTheDocument();
  });

  it("offers a way back to the catalog from the not-found state", async () => {
    vi.mocked(fetchApiById).mockRejectedValue(new Error("Not Found"));
    renderAt("/apis/unknown-id");

    expect(await screen.findByRole("heading", { name: /API not found/i })).toBeInTheDocument();
    expect(screen.getByText("Not Found")).toBeInTheDocument();
    const backLinks = screen.getAllByRole("link", { name: /back to catalog/i });
    expect(backLinks.length).toBeGreaterThanOrEqual(1);
    backLinks.forEach((link) => expect(link).toHaveAttribute("href", "/"));
  });

});
