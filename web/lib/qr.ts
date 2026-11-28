// The entry QR code.
//
// The fan's wallet signs the message "ticket #ID at time T" (EIP-712 typed data).
// The QR code contains:  FT1:<ticketId>:<timestamp>:<signature>
// At the gate, the contract checks that the signature belongs to the CURRENT owner
// and that the code is less than 2 minutes old, so a screenshot stops working quickly.
import type { Address, Hex, WalletClient } from "viem";
import { CHAIN, CONTRACT_ADDRESS } from "./config";

const PREFIX = "FT1";
export const QR_VALIDITY_SECONDS = 120; // same as QR_VALIDITY in the contract
export const QR_REFRESH_SECONDS = 30;

const types = {
  CheckIn: [
    { name: "ticketId", type: "uint256" },
    { name: "timestamp", type: "uint256" },
  ],
} as const;

export async function signEntryQr(walletClient: WalletClient, account: Address, ticketId: bigint, timestamp: bigint) {
  if (!CONTRACT_ADDRESS) throw new Error("Contract address missing");
  const signature = await walletClient.signTypedData({
    account,
    // The "domain" ties the signature to this contract on this chain,
    // so it can't be reused anywhere else.
    domain: { name: "FairTicket", version: "1", chainId: CHAIN.id, verifyingContract: CONTRACT_ADDRESS },
    types,
    primaryType: "CheckIn",
    message: { ticketId, timestamp },
  });
  return `${PREFIX}:${ticketId}:${timestamp}:${signature}`;
}

export function parseEntryQr(text: string): { ticketId: bigint; timestamp: bigint; signature: Hex } | null {
  const parts = text.trim().split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) return null;
  const [, id, time, signature] = parts;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(time) || !/^0x[0-9a-fA-F]+$/.test(signature)) return null;
  return { ticketId: BigInt(id), timestamp: BigInt(time), signature: signature as Hex };
}
