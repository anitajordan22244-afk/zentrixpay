import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWalletConnection } from './useWalletConnection';

const STORAGE_KEY = 'walletAddress';

type FreighterApi = {
  isConnected: () => Promise<{ isConnected: boolean }>;
  getPublicKey: () => Promise<string>;
};

function createFreighterApi(overrides: Partial<FreighterApi> = {}): FreighterApi {
  return {
    isConnected: vi.fn().mockResolvedValue({ isConnected: true }),
    getPublicKey: vi.fn().mockResolvedValue('GABC123'),
    ...overrides,
  };
}

describe('useWalletConnection', () => {
  beforeEach(() => {
    localStorage.clear();
    delete (window as unknown as { freighterApi?: FreighterApi }).freighterApi;
  });

  afterEach(() => {
    localStorage.clear();
    delete (window as unknown as { freighterApi?: FreighterApi }).freighterApi;
    vi.restoreAllMocks();
  });

  it('transitions from restoring to disconnected when no address is stored', async () => {
    const { result } = renderHook(() => useWalletConnection());

    expect(result.current.status).toBe('restoring');

    await waitFor(() => {
      expect(result.current.status).toBe('disconnected');
    });

    expect(result.current.address).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('restores to connected when stored address matches Freighter public key', async () => {
    localStorage.setItem(STORAGE_KEY, 'GABC123');
    const api = createFreighterApi({
      getPublicKey: vi.fn().mockResolvedValue('GABC123'),
    });
    (window as unknown as { freighterApi?: FreighterApi }).freighterApi = api;

    const { result } = renderHook(() => useWalletConnection());

    await waitFor(() => {
      expect(result.current.status).toBe('connected');
    });

    expect(result.current.address).toBe('GABC123');
    expect(result.current.error).toBeNull();
    expect(api.isConnected).toHaveBeenCalled();
    expect(api.getPublicKey).toHaveBeenCalled();
  });

  it('clears storage and ends disconnected when Freighter is unavailable during restore', async () => {
    localStorage.setItem(STORAGE_KEY, 'GABC123');

    const { result } = renderHook(() => useWalletConnection());

    await waitFor(() => {
      expect(result.current.status).toBe('disconnected');
    });

    expect(result.current.address).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('clears storage and ends disconnected when Freighter returns a different address', async () => {
    localStorage.setItem(STORAGE_KEY, 'GABC123');
    const api = createFreighterApi({
      getPublicKey: vi.fn().mockResolvedValue('GDIFFERENT'),
    });
    (window as unknown as { freighterApi?: FreighterApi }).freighterApi = api;

    const { result } = renderHook(() => useWalletConnection());

    await waitFor(() => {
      expect(result.current.status).toBe('disconnected');
    });

    expect(result.current.address).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('connects successfully, stores the address, and sets connected', async () => {
    const api = createFreighterApi({
      isConnected: vi.fn().mockResolvedValue({ isConnected: true }),
      getPublicKey: vi.fn().mockResolvedValue('GABC123'),
    });
    (window as unknown as { freighterApi?: FreighterApi }).freighterApi = api;

    const { result } = renderHook(() => useWalletConnection());

    await waitFor(() => {
      expect(result.current.status).toBe('disconnected');
    });

    await act(async () => {
      await result.current.connect();
    });

    expect(api.isConnected).toHaveBeenCalled();
    expect(api.getPublicKey).toHaveBeenCalled();
    expect(localStorage.getItem(STORAGE_KEY)).toBe('GABC123');
    expect(result.current.address).toBe('GABC123');
    expect(result.current.status).toBe('connected');
    expect(result.current.error).toBeNull();
  });

  it('sets an error when freighterApi is undefined on connect', async () => {
    const { result } = renderHook(() => useWalletConnection());

    await waitFor(() => {
      expect(result.current.status).toBe('disconnected');
    });

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeTruthy();
    expect(result.current.address).toBeNull();
  });

  it('sets an error when Freighter reports it is not connected', async () => {
    const api = createFreighterApi({
      isConnected: vi.fn().mockResolvedValue({ isConnected: false }),
    });
    (window as unknown as { freighterApi?: FreighterApi }).freighterApi = api;

    const { result } = renderHook(() => useWalletConnection());

    await waitFor(() => {
      expect(result.current.status).toBe('disconnected');
    });

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeTruthy();
    expect(result.current.address).toBeNull();
    expect(api.getPublicKey).not.toHaveBeenCalled();
  });

  it('sets an error when getPublicKey returns an empty string', async () => {
    const api = createFreighterApi({
      getPublicKey: vi.fn().mockResolvedValue(''),
    });
    (window as unknown as { freighterApi?: FreighterApi }).freighterApi = api;

    const { result } = renderHook(() => useWalletConnection());

    await waitFor(() => {
      expect(result.current.status).toBe('disconnected');
    });

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeTruthy();
    expect(result.current.address).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('sets an error with the thrown message when getPublicKey throws', async () => {
    const api = createFreighterApi({
      getPublicKey: vi.fn().mockRejectedValue(new Error('User rejected access')),
    });
    (window as unknown as { freighterApi?: FreighterApi }).freighterApi = api;

    const { result } = renderHook(() => useWalletConnection());

    await waitFor(() => {
      expect(result.current.status).toBe('disconnected');
    });

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe('User rejected access');
    expect(result.current.address).toBeNull();
  });

  it('disconnects by clearing storage and resetting state', async () => {
    const api = createFreighterApi({
      getPublicKey: vi.fn().mockResolvedValue('GABC123'),
    });
    (window as unknown as { freighterApi?: FreighterApi }).freighterApi = api;

    const { result } = renderHook(() => useWalletConnection());

    await waitFor(() => {
      expect(result.current.status).toBe('disconnected');
    });

    await act(async () => {
      await result.current.connect();
    });

    expect(result.current.status).toBe('connected');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('GABC123');

    await act(async () => {
      result.current.disconnect();
    });

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(result.current.address).toBeNull();
    expect(result.current.status).toBe('disconnected');
    expect(result.current.error).toBeNull();
  });
});