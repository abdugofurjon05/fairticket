"use client";
import type { ReactNode } from "react";
import { ChainStateProvider } from "@/lib/chain-state";
import { WalletProvider } from "@/lib/wallet";
import { ToastProvider } from "./Toast";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ChainStateProvider>
      <WalletProvider>
        <ToastProvider>{children}</ToastProvider>
      </WalletProvider>
    </ChainStateProvider>
  );
}
