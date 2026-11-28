// Which blockchain the website talks to (set in web/.env.local):
//   NEXT_PUBLIC_CHAIN=local        → Hardhat node on your computer (default)
//   NEXT_PUBLIC_CHAIN=sepolia      → Ethereum Sepolia testnet (used for the course)
//   NEXT_PUBLIC_CHAIN=baseSepolia  → Base Sepolia testnet
import { baseSepolia, hardhat, sepolia } from "viem/chains";
import type { Address } from "viem";
import deployments from "./generated/deployments.json";

const CHAINS = { local: hardhat, sepolia, baseSepolia } as const;
const DEFAULT_RPC: Record<number, string> = {
  [sepolia.id]: "https://ethereum-sepolia-rpc.publicnode.com",
  [baseSepolia.id]: "https://sepolia.base.org",
};

export const CHAIN = CHAINS[(process.env.NEXT_PUBLIC_CHAIN ?? "local") as keyof typeof CHAINS] ?? hardhat;
export const IS_LOCAL = CHAIN.id === hardhat.id;
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || DEFAULT_RPC[CHAIN.id] || CHAIN.rpcUrls.default.http[0];

export const CONTRACT_ADDRESS = (deployments as Record<string, string>)[String(CHAIN.id)] as Address | undefined;

/** On the local chain, the first accounts of the Hardhat node play these roles (same order as dev-setup.ts). */
export const LOCAL_ROLES = ["Platform", "Organizer", "Alice (fan)", "Bob (fan)", "Carol (fan)", "Gate staff"];

export const EXPLORER_URL = CHAIN.blockExplorers?.default.url;
