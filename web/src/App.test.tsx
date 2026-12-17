import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import App from "./App.js";
import {
  fetchApis,
  fetchMyApis,
  registerPublisher,
  type OwnerApi,
  type PublicApi,
} from "./api/apis.js";
import { makeOwnerApi, makePublicApi } from "./test/fixtures.js";

vi.mock("./api/apis.js", async () => {
  const actual = await vi.importActual<typeof import("./api/apis.js")>("./api/apis.js");
  return {
    ...actual,
    fetchApis: vi.fn(),
    fetchMyApis: vi.fn(),
    registerPublisher: vi.fn(),
    createApi: vi.fn(),
    updateApi: vi.fn(),
    verifyApiOwnership: vi.fn(),
    fetchApiStats: vi.fn(),
    fetchApiById: vi.fn(),
  };
});

const weather: PublicApi = makePublicApi();

const owned: OwnerApi = makeOwnerApi();

beforeEach(() => {
  vi.mocked(fetchApis).mockReset().mockResolvedValue([weather]);
  vi.mocked(fetchMyApis).mockReset().mockResolvedValue([owned]);
  vi.mocked(registerPublisher).mockReset();
  localStorage.clear();
  sessionStorage.clear();
});

function renderApp(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe("App", () => {
  it("lists APIs with price and methods", async () => {
    renderApp();
    expect(await screen.findByText("Weather API")).toBeInTheDocument();
    expect(screen.getByText(/0\.01 USDC/)).toBeInTheDocument();
    expect(screen.getByText("POST")).toBeInTheDocument();
  });

  it("searches the catalog", async () => {
    renderApp();
    await screen.findByText("Weather API");
    await userEvent.type(screen.getByLabelText("Search APIs"), "geo");
    await waitFor(() => expect(fetchApis).toHaveBeenLastCalledWith("geo", expect.anything()));
  });

  it("opens the try-it console with the call preview", async () => {
    renderApp();
    await userEvent.click(await screen.findByRole("button", { name: "Try it" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Path"), "forecast/lagos");
    expect(screen.getByText("GET http://gw.test/api/api1/forecast/lagos")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Connect Freighter/ })).toBeInTheDocument();
  });

  it("registers a provider and shows the API key once", async () => {
    vi.mocked(registerPublisher).mockResolvedValue({
      id: "p1",
      name: "Ada",
      email: "ada@example.com",
      walletAddress: "GADA",
      apiKey: "zp_secret",
    });
    renderApp();
    await userEvent.click(screen.getByRole("button", { name: "Sell your API" }));
    await userEvent.type(screen.getByLabelText("Name"), "Ada");
    await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Payout wallet"), "GADA");
    await userEvent.click(screen.getByRole("button", { name: "Register" }));
    expect(await screen.findByText("zp_secret")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /I saved it/ }));
    expect(await screen.findByText("Ownership not verified")).toBeInTheDocument();
    expect(screen.getByText("zentrixpay-verification=abc")).toBeInTheDocument();
    expect(fetchMyApis).toHaveBeenCalledWith("zp_secret");
  });

  it("opens and closes the keyboard shortcuts dialog", async () => {
    renderApp();
    await screen.findByText("Weather API");
    await userEvent.click(screen.getByRole("button", { name: "Help" }));
    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getAllByText("Browse APIs").length).toBeGreaterThan(1);

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).not.toBeInTheDocument();
  });

  it("opens the keyboard shortcuts dialog with ?", async () => {
    renderApp();
    await screen.findByText("Weather API");
    await userEvent.keyboard("?");
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("switches main tabs with number keys", async () => {
    renderApp();
    await screen.findByText("Weather API");
    await userEvent.keyboard("2");
    expect(await screen.findByText("Your passes and credits")).toBeInTheDocument();
    await userEvent.keyboard("3");
    expect(await screen.findByText("Become a provider")).toBeInTheDocument();
    await userEvent.keyboard("1");
    expect(await screen.findByText("Weather API")).toBeInTheDocument();
  });

  it("ignores shortcuts while typing in a field", async () => {
    renderApp();
    await screen.findByText("Weather API");
    const search = screen.getByLabelText("Search APIs");
    await userEvent.type(search, "?2");
    expect(search).toHaveValue("?2");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "APIs you can call" })).toBeInTheDocument();
  });

  it("ignores global shortcuts while another dialog is open", async () => {
    renderApp();
    await userEvent.click(await screen.findByRole("button", { name: "Try it" }));
    expect(screen.getByRole("dialog", { name: "Try Weather API" })).toBeInTheDocument();
    await userEvent.keyboard("2");
    expect(screen.queryByText("Your passes and credits")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Try Weather API" })).toBeInTheDocument();
  });
});
