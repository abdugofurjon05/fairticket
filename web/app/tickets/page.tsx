"use client";
// MY TICKETS: show the entry QR code, resell, cancel a listing, or claim a refund.
import { useState } from "react";
import { formatEther, parseEther } from "viem";
import { BalancePanel } from "@/components/BalancePanel";
import { TicketQr } from "@/components/TicketQr";
import { Badge, Button, Card, Input, Loading, Notice, PageTitle } from "@/components/ui";
import { useChainState } from "@/lib/chain-state";
import { read } from "@/lib/contract";
import { dateTime, eth } from "@/lib/format";
import { useChainData, useSend } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";

const TICKET_EXPIRY_SECONDS = 86_400; // same as TICKET_EXPIRY in the contract

export default function MyTicketsPage() {
  const { address } = useWallet();

  const { data: tickets, loaded, error } = useChainData(async () => {
    if (!address) return [];
    // The contract keeps a list of each wallet's tickets (ERC-721 Enumerable).
    const count = await read("balanceOf", [address]);
    const ids = await Promise.all(
      Array.from({ length: Number(count) }, (_, i) => read("tokenOfOwnerByIndex", [address, BigInt(i)])),
    );
    return Promise.all(
      ids.map(async (id) => {
        const ticket = await read("getTicket", [id]);
        const [event, listingPrice, cap, resaleOpen] = await Promise.all([
          read("getEvent", [ticket.eventId]),
          read("listingPrice", [id]),
          read("resaleCap", [id]),
          read("isResaleOpen", [ticket.eventId]),
        ]);
        return { id, ticket, event, listingPrice, cap, resaleOpen };
      }),
    );
  }, [address]);

  return (
    <>
      <PageTitle title="My tickets" subtitle="Your tickets live in your wallet. Show the QR code at the gate." />
      <BalancePanel explanation="Money from your resales and refunds" />
      {!address && <Notice>Connect a wallet to see your tickets.</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}
      {address && !loaded && <Loading />}
      {loaded && tickets?.length === 0 && <Notice>You don&apos;t have tickets yet. Buy one on the Events page.</Notice>}
      <div className="grid gap-4">
        {tickets?.map((t) => <TicketCard key={t.id} {...t} />)}
      </div>
    </>
  );
}

type TicketCardProps = {
  id: bigint;
  ticket: { eventId: bigint; used: boolean };
  event: { name: string; venue: string; startTime: bigint; price: bigint; cancelled: boolean };
  listingPrice: bigint;
  cap: bigint;
  resaleOpen: boolean;
};

function TicketCard({ id, ticket, event, listingPrice, cap, resaleOpen }: TicketCardProps) {
  const { now } = useChainState();
  const { send, busy } = useSend();
  const [showQr, setShowQr] = useState(false);
  const [price, setPrice] = useState(formatEther(event.price));

  const expired = now > Number(event.startTime) + TICKET_EXPIRY_SECONDS;
  const listed = listingPrice > 0n;
  const usable = !ticket.used && !event.cancelled && !expired;

  const status = event.cancelled
    ? { label: "Event cancelled", tone: "bad" as const }
    : ticket.used
      ? { label: "Used", tone: "muted" as const }
      : expired
        ? { label: "Expired", tone: "muted" as const }
        : listed
          ? { label: `For sale at ${eth(listingPrice)}`, tone: "warn" as const }
          : { label: "Valid", tone: "ok" as const };

  function list() {
    let wei: bigint;
    try {
      wei = parseEther(price);
    } catch {
      return;
    }
    void send(`Listing ticket #${id}`, "listForResale", [id, wei]);
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{event.name}</h2>
          <p className="text-sm text-muted">
            {event.venue} · {dateTime(event.startTime)}
          </p>
          <p className="mt-1 text-xs text-muted">
            Ticket #{id.toString()} · face value {eth(event.price)}
          </p>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {usable && (
          <Button onClick={() => setShowQr((s) => !s)}>{showQr ? "Hide entry code" : "Show entry QR code"}</Button>
        )}
        {listed && (
          <Button variant="secondary" disabled={!!busy} onClick={() => send(`Removing ticket #${id} from sale`, "cancelListing", [id])}>
            Stop selling
          </Button>
        )}
        {event.cancelled && (
          <Button disabled={!!busy} onClick={() => send(`Claiming refund for ticket #${id}`, "claimRefund", [id])}>
            Claim refund ({eth(event.price)})
          </Button>
        )}
      </div>

      {usable && !listed && resaleOpen && (
        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <div className="w-40">
            <Input
              label="Resale price (ETH)"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              inputMode="decimal"
              hint={`Max ${eth(cap)} (110%)`}
            />
          </div>
          <Button variant="secondary" disabled={!!busy} onClick={list} className="mb-5">
            Sell this ticket
          </Button>
        </div>
      )}
      {usable && !resaleOpen && <p className="mt-3 text-xs text-muted">Resale is closed for this event.</p>}

      {showQr && usable && <TicketQr ticketId={id} />}
    </Card>
  );
}
