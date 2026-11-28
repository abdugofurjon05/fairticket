"use client";
// RESALE MARKET: tickets other fans are selling. Prices are capped by the contract.
import { Badge, Button, Card, Loading, Notice, PageTitle } from "@/components/ui";
import { read } from "@/lib/contract";
import { dateTime, eth, shortAddress } from "@/lib/format";
import { useChainData, useSend } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";

export default function ResalePage() {
  const { address } = useWallet();
  const { send, busy } = useSend();

  const { data: listings, loaded, error } = useChainData(async () => {
    const ids = await read("getListedTickets");
    return Promise.all(
      ids.map(async (id) => {
        const [price, seller, ticket] = await Promise.all([read("listingPrice", [id]), read("ownerOf", [id]), read("getTicket", [id])]);
        const event = await read("getEvent", [ticket.eventId]);
        return { id, price, seller, event };
      }),
    );
  }, []);

  return (
    <>
      <PageTitle
        title="Resale"
        subtitle="Fans reselling tickets. The price can be at most 110% of face value, and payment and ticket move in one transaction, so nobody can take your money without giving you the ticket."
      />
      {error && <Notice tone="bad">{error}</Notice>}
      {!loaded && <Loading />}
      {loaded && listings?.length === 0 && <Notice>No tickets for sale right now.</Notice>}

      <div className="grid gap-3">
        {listings?.map(({ id, price, seller, event }) => {
          const mine = seller.toLowerCase() === address?.toLowerCase();
          const markup = event.price > 0n ? Number(((price - event.price) * 1000n) / event.price) / 10 : 0;
          return (
            <Card key={id} className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">
                  {event.name} <span className="text-sm font-normal text-muted">· ticket #{id.toString()}</span>
                </h2>
                <p className="text-sm text-muted">
                  {event.venue} · {dateTime(event.startTime)} · seller {shortAddress(seller)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="font-semibold">{eth(price)}</p>
                  <p className="text-xs text-muted">
                    face value {eth(event.price)} ({markup >= 0 ? "+" : ""}
                    {markup}%)
                  </p>
                </div>
                {mine ? (
                  <Badge tone="muted">Your listing</Badge>
                ) : (
                  <Button disabled={!address || !!busy} onClick={() => send(`Buying ticket #${id}`, "buyResale", [id], price)}>
                    Buy
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
