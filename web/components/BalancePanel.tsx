"use client";
// Shows money waiting for this wallet (sales, refunds, organizer income) with a Withdraw button.
import { read } from "@/lib/contract";
import { eth } from "@/lib/format";
import { useChainData, useSend } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";
import { Button, Card } from "./ui";

export function BalancePanel({ explanation }: { explanation: string }) {
  const { address } = useWallet();
  const { send, busy } = useSend();
  const { data: balance } = useChainData(async () => (address ? read("pendingWithdrawals", [address]) : 0n), [address]);

  if (!balance) return null;
  return (
    <Card className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-sm text-muted">{explanation}</p>
        <p className="text-xl font-semibold">{eth(balance)}</p>
      </div>
      <Button onClick={() => send("Withdraw", "withdraw")} disabled={!!busy}>
        Withdraw to my wallet
      </Button>
    </Card>
  );
}
