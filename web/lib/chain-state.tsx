"use client";
// Keeps track of the blockchain's latest block and clock.
// Every page re-reads its data when a new block arrives, so the screen stays up to date.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IS_LOCAL, RPC_URL } from "./config";
import { publicClient } from "./contract";

type ChainState = {
  /** Latest block number. Changes after every transaction. */
  blockNumber: bigint;
  /** Changes when data should be re-read right away (after our own transactions). */
  refreshKey: number;
  /** Blockchain time in seconds, updated every second (0 until loaded). Use for display. */
  now: number;
  /** Blockchain time in seconds, read fresh. Use inside event handlers and effects. */
  getChainNow: () => number;
  refresh: () => void;
  syncClock: () => Promise<void>;
  rpcError: string | null;
};

const ChainStateContext = createContext<ChainState | null>(null);

export function ChainStateProvider({ children }: { children: ReactNode }) {
  const [blockNumber, setBlockNumber] = useState(0n);
  const [refreshKey, setRefreshKey] = useState(0);
  const [now, setNow] = useState(0);
  const [rpcError, setRpcError] = useState<string | null>(null);
  // Difference between blockchain time and this device's clock. We use blockchain time
  // everywhere, so a phone with a wrong clock still makes valid QR codes.
  const offset = useRef(0);

  const getChainNow = useCallback(() => Math.floor(Date.now() / 1000 + offset.current), []);

  const syncClock = useCallback(async () => {
    // On the local chain the "pending" block shows the time the next block will get
    // (this includes any fast-forward done for the demo).
    const block = await publicClient.getBlock({ blockTag: IS_LOCAL ? "pending" : "latest" });
    offset.current = Number(block.timestamp) - Date.now() / 1000;
    setNow(getChainNow());
  }, [getChainNow]);

  useEffect(() => {
    let firstBlock = true;
    const unwatch = publicClient.watchBlockNumber({
      emitOnBegin: true,
      onBlockNumber: (n) => {
        setBlockNumber(n);
        setRpcError(null);
        // Locally the clock can jump (time machine), so sync on every block.
        if (IS_LOCAL || firstBlock) syncClock().catch(() => {});
        firstBlock = false;
      },
      onError: () => setRpcError(`Can't reach the blockchain at ${RPC_URL}.`),
    });
    const tick = setInterval(() => setNow(getChainNow()), 1_000);
    const resync = setInterval(() => syncClock().catch(() => {}), 30_000);
    return () => {
      unwatch();
      clearInterval(tick);
      clearInterval(resync);
    };
  }, [getChainNow, syncClock]);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  const value = useMemo(
    () => ({ blockNumber, refreshKey, now, getChainNow, refresh, syncClock, rpcError }),
    [blockNumber, refreshKey, now, getChainNow, refresh, syncClock, rpcError],
  );
  return <ChainStateContext.Provider value={value}>{children}</ChainStateContext.Provider>;
}

export function useChainState() {
  const ctx = useContext(ChainStateContext);
  if (!ctx) throw new Error("useChainState must be used inside ChainStateProvider");
  return ctx;
}
