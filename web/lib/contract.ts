// The connection to the blockchain for READING (free, no wallet needed).
import { createPublicClient, createTestClient, http } from "viem";
import { CHAIN, CONTRACT_ADDRESS, IS_LOCAL, RPC_URL } from "./config";
import { fairTicketAbi } from "./generated/fairTicketAbi";

export { fairTicketAbi };

export const publicClient = createPublicClient({
  chain: CHAIN,
  transport: http(RPC_URL),
  pollingInterval: IS_LOCAL ? 1_000 : 2_000,
});

/** Local chain only: lets the demo fast-forward time (e.g. to show refunds or the resale cutoff). */
export const testClient = IS_LOCAL ? createTestClient({ chain: CHAIN, mode: "hardhat", transport: http(RPC_URL) }) : null;

/** Shortcut for reading from the FairTicket contract. */
export function read<const F extends ReadFunctionName>(functionName: F, args?: readonly unknown[]) {
  if (!CONTRACT_ADDRESS) throw new Error("Contract address missing");
  return publicClient.readContract({
    address: CONTRACT_ADDRESS,
    abi: fairTicketAbi,
    functionName,
    args,
  } as Parameters<typeof publicClient.readContract>[0]) as Promise<ReadResult<F>>;
}

// ── Types ──────────────────────────────────────────────────────────────
import type { ContractFunctionName, ContractFunctionReturnType } from "viem";

type Abi = typeof fairTicketAbi;
export type ReadFunctionName = ContractFunctionName<Abi, "view" | "pure">;
export type WriteFunctionName = ContractFunctionName<Abi, "nonpayable" | "payable">;
type ReadResult<F extends ReadFunctionName> = ContractFunctionReturnType<Abi, "view" | "pure", F>;

export type EventInfo = ReadResult<"getEvent">;
export type TicketInfo = ReadResult<"getTicket">;
