declare global {
  interface Window {
    freighterApi?: {
      signTransaction: (xdr: string, options: { networkPassphrase: string }) => Promise<string>;
      isConnected: () => Promise<boolean>;
      getPublicKey: () => Promise<string>;
      isLocked?: () => Promise<boolean>;
      getNetwork?: () => Promise<string | { network: string; networkPassphrase?: string }>;
      onNetworkChange?: (listener: (network: string) => void) => void | (() => void);
      offNetworkChange?: (listener: (network: string) => void) => void;
    };
  }
}

export {};