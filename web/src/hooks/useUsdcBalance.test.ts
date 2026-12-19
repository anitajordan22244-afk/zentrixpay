import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('@zentrixpay/registry-client', () => ({
  networks: {
    testnet: {
      horizonUrl: 'https://horizon-testnet.example.com',
    },
  },
}));

import { useUsdcBalance } from './useUsdcBalance';

const USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

function makeAccountResponse(balances: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }>) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ balances }),
  } as unknown as Response;
}

describe('useUsdcBalance', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('returns idle state when address is null', () => {
    const { result } = renderHook(() => useUsdcBalance(null));

    expect(result.current.status).toBe('idle');
    expect(result.current.balance).toBeNull();
    expect(result.current.error).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('transitions to loading then ready with the USDC balance from a matching trustline', async () => {
    const address = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeAccountResponse([
        { asset_type: 'native', balance: '100.0000000' },
        {
          asset_type: 'credit_alphanum4',
          asset_code: 'USDC',
          asset_issuer: USDC_ISSUER,
          balance: '42.5000000',
        },
      ]),
    );

    const { result } = renderHook(() => useUsdcBalance(address));

    expect(result.current.status).toBe('loading');

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    expect(result.current.balance).toBe('42.5000000');
    expect(result.current.error).toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('resolves to balance "0" when the USDC trustline is missing', async () => {
    const address = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeAccountResponse([{ asset_type: 'native', balance: '100.0000000' }]),
    );

    const { result } = renderHook(() => useUsdcBalance(address));

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    expect(result.current.balance).toBe('0');
    expect(result.current.error).toBeNull();
  });

  it('resolves to ready with balance "0" on a 404 response', async () => {
    const address = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ title: 'Resource Missing' }),
    } as unknown as Response);

    const { result } = renderHook(() => useUsdcBalance(address));

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    expect(result.current.balance).toBe('0');
    expect(result.current.error).toBeNull();
  });

  it('sets error state with the Horizon error message on a non-OK response', async () => {
    const address = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ title: 'Internal Server Error' }),
    } as unknown as Response);

    const { result } = renderHook(() => useUsdcBalance(address));

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });

    expect(result.current.error).toBe('Internal Server Error');
    expect(result.current.balance).toBeNull();
  });

  it('sets error state when the network request rejects', async () => {
    const address = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
    (global.fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Network down'));

    const { result } = renderHook(() => useUsdcBalance(address));

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });

    expect(result.current.error).toBe('Network down');
    expect(result.current.balance).toBeNull();
  });

  it('aborts the previous request and refetches when the address changes', async () => {
    const addressA = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
    const addressB = 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBWHF';

    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

    fetchMock.mockImplementationOnce(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );

    fetchMock.mockResolvedValueOnce(
      makeAccountResponse([
        {
          asset_type: 'credit_alphanum4',
          asset_code: 'USDC',
          asset_issuer: USDC_ISSUER,
          balance: '7.0000000',
        },
      ]),
    );

    const { result, rerender } = renderHook(({ address }) => useUsdcBalance(address), {
      initialProps: { address: addressA },
    });

    expect(result.current.status).toBe('loading');

    rerender({ address: addressB });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    expect(result.current.balance).toBe('7.0000000');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstInit = fetchMock.mock.calls[0][1] as RequestInit | undefined;
    expect(firstInit?.signal?.aborted).toBe(true);
  });

  it('ignores AbortError and does not set error state', async () => {
    const address = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

    fetchMock.mockImplementationOnce(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );

    const { result, unmount } = renderHook(() => useUsdcBalance(address));

    expect(result.current.status).toBe('loading');

    unmount();

    await new Promise((r) => setTimeout(r, 0));

    expect(result.current.status).not.toBe('error');
    expect(result.current.error).toBeNull();
  });
});