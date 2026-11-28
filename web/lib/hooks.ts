"use client";
import { useCallback, useEffect, useState, type DependencyList } from "react";
import type { WalletClient } from "viem";
import { useToast } from "@/components/Toast";
import { useChainState } from "./chain-state";
import { CONTRACT_ADDRESS } from "./config";
import { fairTicketAbi, publicClient, type WriteFunctionName } from "./contract";
import { friendlyError } from "./errors";
import { useWallet } from "./wallet";

/**
 * Reads data from the blockchain and reads it again after every new block.
 * Reading is free: no wallet, no gas.
 */
export function useChainData<T>(fetcher: () => Promise<T>, deps: DependencyList) {
  const { blockNumber, refreshKey } = useChainState();
  const [state, setState] = useState<{ data?: T; error?: string; loaded: boolean }>({ loaded: false });

  useEffect(() => {
    let cancelled = false;
    fetcher().then(
      (data) => !cancelled && setState({ data, loaded: true }),
      (error) => !cancelled && setState((s) => ({ ...s, error: friendlyError(error), loaded: true })),
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on new blocks and on the caller's deps
  }, [blockNumber, refreshKey, ...deps]);

  return state;
}

/**
 * Sends a transaction to the contract (writing costs gas).
 * Step 1: simulate it for free, so we can show a clear error BEFORE asking the wallet.
 * Step 2: the wallet signs and sends it.
 * Step 3: wait until it's included in a block.
 */
export function useSend() {
  const { walletClient, address } = useWallet();
  const { refresh } = useChainState();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const send = useCallback(
    async (label: string, functionName: WriteFunctionName, args: readonly unknown[] = [], value?: bigint) => {
      if (!walletClient || !address || !CONTRACT_ADDRESS) {
        toast.show("error", "Connect a wallet first.");
        return false;
      }
      setBusy(label);
      toast.show("pending", `${label}…`);
      try {
        const { request } = await publicClient.simulateContract({
          address: CONTRACT_ADDRESS,
          abi: fairTicketAbi,
          functionName,
          args,
          value,
          account: address,
        } as Parameters<typeof publicClient.simulateContract>[0]);

        const hash = await walletClient.writeContract(request as Parameters<WalletClient["writeContract"]>[0]);
        toast.show("pending", `${label}: waiting for the blockchain to confirm…`);

        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error("The transaction failed.");

        toast.show("success", `${label}: done ✓`);
        refresh();
        return true;
      } catch (error) {
        toast.show("error", friendlyError(error));
        return false;
      } finally {
        setBusy(null);
      }
    },
    [walletClient, address, toast, refresh],
  );

  return { send, busy };
}
