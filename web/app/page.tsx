"use client";
// EVENTS: browse events and buy tickets (first sale).
import { Badge, Button, Card, Loading, Notice, PageTitle } from "@/components/ui";
import { useChainState } from "@/lib/chain-state";
import { CONTRACT_ADDRESS } from "@/lib/config";
import { read } from "@/lib/contract";
import { eventStatus, loadEvents } from "@/lib/data";
import { dateTime, eth, timeUntil } from "@/lib/format";
import { useChainData, useSend } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";

export default function EventsPage() {
  const { address } = useWallet();
  const { now } = useChainState();
  const { send, busy } = useSend();

  const { data, loaded, error } = useChainData(async () => {
    const events = await loadEvents();
    // How many tickets this wallet already bought per event (for the per-wallet limit).
    const bought = address ? await Promise.all(events.map((e) => read("boughtCount", [e.id, address]))) : [];
    return events.map((e, i) => ({ ...e, bought: bought[i] ?? 0n }));
  }, [address]);

  if (!CONTRACT_ADDRESS) {
    return (
      <Notice tone="warn">
        No contract found for this network. For local development run <code>npm run node</code> and{" "}
        <code>npm run dev:setup</code> in the <code>contracts</code> folder.
      </Notice>
    );
  }

  return (
    <>
      <PageTitle
        title="Events"
        subtitle="Every ticket is a token on the blockchain. It can't be copied, resale is capped at 110%, and only the real owner gets in."
      />
      {error && <Notice tone="bad">{error}</Notice>}
      {!loaded && <Loading />}
      {loaded && data?.length === 0 && <Notice>No events yet. Organizers can create one on the Organizer page.</Notice>}

      <div className="grid gap-4 sm:grid-cols-2">
        {data?.map((e) => {
          const status = eventStatus(e, now);
          const limitReached = e.bought >= BigInt(e.maxPerWallet);
          const left = e.maxTickets - e.sold;
          return (
            <Card key={e.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">{e.name}</h2>
                  <p className="text-sm text-muted">{e.venue}</p>
                </div>
                <Badge tone={status.tone}>{status.label}</Badge>
              </div>
              <p className="text-sm">
                {dateTime(e.startTime)} <span className="text-muted">· {timeUntil(Number(e.startTime) - now)}</span>
              </p>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-xl font-semibold">{eth(e.price)}</p>
                  <p className="text-xs text-muted">
                    {left} of {e.maxTickets} left · max {e.maxPerWallet} per person
                    {e.bought > 0n && ` · you have ${e.bought}`}
                  </p>
                </div>
                <Button
                  disabled={!status.onSale || limitReached || !address || !!busy}
                  onClick={() => send(`Buying a ticket for ${e.name}`, "buyTicket", [e.id], e.price)}
                  title={limitReached ? "You reached the limit per person" : undefined}
                >
                  {limitReached ? "Limit reached" : "Buy ticket"}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
