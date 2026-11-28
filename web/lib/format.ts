import { formatEther } from "viem";

/** 10000000000000000n → "0.01 ETH" */
export function eth(wei: bigint) {
  return `${formatEther(wei)} ETH`;
}

/** Unix seconds → "Sat 5 Dec, 18:00" */
export function dateTime(unixSeconds: bigint | number) {
  return new Date(Number(unixSeconds) * 1000).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** 0x70997970C51812dc3A010C7d01b50e0d17dc79C8 → "0x7099…79C8" */
export function shortAddress(address?: string) {
  return address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "";
}

/** Seconds until something happens → "in 3 days" / "in 5 hours" / "started" */
export function timeUntil(seconds: number) {
  if (seconds <= 0) return "started";
  const days = Math.floor(seconds / 86_400);
  if (days >= 1) return `in ${days} day${days === 1 ? "" : "s"}`;
  const hours = Math.floor(seconds / 3_600);
  if (hours >= 1) return `in ${hours} hour${hours === 1 ? "" : "s"}`;
  return `in ${Math.max(1, Math.floor(seconds / 60))} min`;
}
