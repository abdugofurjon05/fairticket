"use client";
import { useState } from "react";
import { useChainState } from "@/lib/chain-state";
import { CHAIN, CONTRACT_ADDRESS, EXPLORER_URL, IS_LOCAL } from "@/lib/config";
import { testClient } from "@/lib/contract";
import { dateTime, shortAddress } from "@/lib/format";
import { Button } from "./ui";

export function Footer() {
  return (
    <footer className="mt-12 border-t border-line">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-muted">
        <p>
          Network: {CHAIN.name} · Contract:{" "}
          {CONTRACT_ADDRESS && EXPLORER_URL ? (
            <a className="underline" href={`${EXPLORER_URL}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer">
              {shortAddress(CONTRACT_ADDRESS)}
            </a>
          ) : (
            <span className="font-mono">{shortAddress(CONTRACT_ADDRESS) || "not deployed"}</span>
          )}
        </p>
        {IS_LOCAL && <TimeMachine />}
      </div>
    </footer>
  );
}

/** Local demo only: move the blockchain's clock forward (e.g. to show the resale cutoff or refunds). */
function TimeMachine() {
  const { now, syncClock, refresh } = useChainState();
  const [busy, setBusy] = useState(false);

  async function jump(seconds: number) {
    if (!testClient) return;
    setBusy(true);
    try {
      await testClient.increaseTime({ seconds });
      await testClient.mine({ blocks: 1 });
      await syncClock();
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>Chain time: {now ? dateTime(now) : "…"}</span>
      <Button variant="secondary" className="px-2 py-1 text-xs" disabled={busy} onClick={() => jump(3600)}>
        +1 hour
      </Button>
      <Button variant="secondary" className="px-2 py-1 text-xs" disabled={busy} onClick={() => jump(86_400)}>
        +1 day
      </Button>
      <Button variant="secondary" className="px-2 py-1 text-xs" disabled={busy} onClick={() => jump(7 * 86_400)}>
        +7 days
      </Button>
    </div>
  );
}
