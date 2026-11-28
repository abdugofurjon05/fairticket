"use client";
// The user's wallet: who they are (address) and how they sign transactions.
//
// Two modes:
//   Local chain  → the Hardhat node's test accounts. You pick a role (Alice, Organizer, Gate staff...)
//                  from a menu. The node signs for you, so there are no popups.
//                  Each browser tab can act as a different person.
//   Testnet      → a real browser wallet (MetaMask, Coinbase Wallet, ...) via window.ethereum.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createWalletClient, custom, getAddress, http, type Address, type EIP1193Provider, type WalletClient } from "viem";
import { CHAIN, IS_LOCAL, LOCAL_ROLES, RPC_URL } from "./config";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

type WalletState = {
  address?: Address;
  walletClient?: WalletClient;
  /** True when signing happens without a popup, so QR codes can refresh automatically. */
  signsSilently: boolean;
  /** Local chain only: the test accounts, in role order. */
  localAccounts: Address[];
  localIndex: number;
  selectLocalAccount: (index: number) => void;
  hasBrowserWallet: boolean;
  connect: () => Promise<void>;
  disconnect: () => void;
};

const WalletContext = createContext<WalletState | null>(null);
const SESSION_KEY = "fairticket.localAccount";
const DEFAULT_LOCAL_INDEX = 2; // Alice (fan)

function localWallet(address: Address) {
  // A "json-rpc" account: the Hardhat node holds the key and signs.
  return createWalletClient({ account: address, chain: CHAIN, transport: http(RPC_URL) });
}

function browserWallet(provider: EIP1193Provider, address: Address) {
  return createWalletClient({ account: address, chain: CHAIN, transport: custom(provider) });
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<Address>();
  const [walletClient, setWalletClient] = useState<WalletClient>();
  const [localAccounts, setLocalAccounts] = useState<Address[]>([]);
  const [localIndex, setLocalIndex] = useState(DEFAULT_LOCAL_INDEX);
  const [hasBrowserWallet, setHasBrowserWallet] = useState(false);

  const applyAccount = useCallback((next: Address | undefined, client: WalletClient | undefined) => {
    setAddress(next);
    setWalletClient(client);
  }, []);

  // ── Local mode: load the node's accounts and the role chosen in this tab ──
  useEffect(() => {
    if (!IS_LOCAL) return;
    let cancelled = false;
    // Ask the Hardhat node which test accounts it has.
    createWalletClient({ chain: CHAIN, transport: http(RPC_URL) })
      .getAddresses()
      .then((accounts) => {
        if (cancelled) return;
        const list = accounts.slice(0, LOCAL_ROLES.length).map((a) => getAddress(a));
        let index = DEFAULT_LOCAL_INDEX;
        try {
          const saved = Number(sessionStorage.getItem(SESSION_KEY));
          if (Number.isInteger(saved) && saved >= 0 && saved < list.length) index = saved;
        } catch {
          // storage unavailable: use the default role
        }
        setLocalAccounts(list);
        setLocalIndex(index);
        if (list[index]) applyAccount(list[index], localWallet(list[index]));
      })
      .catch(() => {
        // node not running: ChainStateProvider shows the error banner
      });
    return () => {
      cancelled = true;
    };
  }, [applyAccount]);

  const selectLocalAccount = useCallback(
    (index: number) => {
      const next = localAccounts[index];
      if (!next) return;
      setLocalIndex(index);
      applyAccount(next, localWallet(next));
      try {
        sessionStorage.setItem(SESSION_KEY, String(index));
      } catch {
        // ignore
      }
    },
    [localAccounts, applyAccount],
  );

  // ── Browser wallet mode: reconnect silently if already approved, follow account changes ──
  useEffect(() => {
    if (IS_LOCAL) return;
    const provider = window.ethereum;
    if (!provider) return;
    let cancelled = false;

    provider
      .request({ method: "eth_accounts" })
      .then((accounts) => {
        if (cancelled) return;
        setHasBrowserWallet(true);
        if (accounts[0]) applyAccount(getAddress(accounts[0]), browserWallet(provider, getAddress(accounts[0])));
      })
      .catch(() => {});

    const onAccountsChanged = (accounts: string[]) => {
      if (accounts[0]) applyAccount(getAddress(accounts[0]), browserWallet(provider, getAddress(accounts[0])));
      else applyAccount(undefined, undefined);
    };
    provider.on("accountsChanged", onAccountsChanged);
    return () => {
      cancelled = true;
      provider.removeListener("accountsChanged", onAccountsChanged);
    };
  }, [applyAccount]);

  const connect = useCallback(async () => {
    const provider = window.ethereum;
    if (!provider) throw new Error("No browser wallet found. Install MetaMask or Coinbase Wallet.");
    const [first] = await provider.request({ method: "eth_requestAccounts" });
    if (!first) return;
    const client = browserWallet(provider, getAddress(first));
    // Make sure the wallet is on the right network (adds it if the wallet doesn't know it yet).
    try {
      await client.switchChain({ id: CHAIN.id });
    } catch {
      await client.addChain({ chain: CHAIN });
    }
    applyAccount(getAddress(first), client);
  }, [applyAccount]);

  const disconnect = useCallback(() => applyAccount(undefined, undefined), [applyAccount]);

  const value = useMemo<WalletState>(
    () => ({
      address,
      walletClient,
      signsSilently: IS_LOCAL,
      localAccounts,
      localIndex,
      selectLocalAccount,
      hasBrowserWallet,
      connect,
      disconnect,
    }),
    [address, walletClient, localAccounts, localIndex, selectLocalAccount, hasBrowserWallet, connect, disconnect],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}
