"use client";
// ORGANIZER: create events, choose gate staff, cancel events, release ticket money.
// PLATFORM (contract owner): approve organizers.
import { useState, type FormEvent } from "react";
import { isAddress, parseEther, type Address } from "viem";
import { BalancePanel } from "@/components/BalancePanel";
import { Badge, Button, Card, Input, Loading, Notice, PageTitle } from "@/components/ui";
import { useChainState } from "@/lib/chain-state";
import { IS_LOCAL } from "@/lib/config";
import { read } from "@/lib/contract";
import { eventStatus, loadEvents, type EventWithId } from "@/lib/data";
import { dateTime, eth } from "@/lib/format";
import { useChainData, useSend } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";

export default function OrganizerPage() {
  const { address } = useWallet();

  const { data, loaded, error } = useChainData(async () => {
    const [owner, approved, events] = await Promise.all([
      read("owner"),
      address ? read("isApprovedOrganizer", [address]) : Promise.resolve(false),
      loadEvents(),
    ]);
    const mine = events.filter((e) => e.organizer.toLowerCase() === address?.toLowerCase());
    const escrows = await Promise.all(mine.map((e) => read("eventEscrow", [e.id])));
    return { owner, approved, mine: mine.map((e, i) => ({ ...e, escrow: escrows[i] })) };
  }, [address]);

  const isPlatform = !!address && data?.owner.toLowerCase() === address.toLowerCase();

  return (
    <>
      <PageTitle title="Organizer" subtitle="Create events, choose who scans tickets at the gate, and collect your income." />
      {!address && <Notice>Connect a wallet first.</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}
      {address && !loaded && <Loading />}

      {isPlatform && <PlatformAdmin />}
      {loaded && address && (
        <BalancePanel explanation={isPlatform ? "Platform fees ready to withdraw" : "Your income from ticket sales and resale fees"} />
      )}

      {loaded && address && !data?.approved && !isPlatform && (
        <Notice>
          This wallet isn&apos;t an approved organizer. The platform approves organizers so nobody can sell tickets for a fake event.
          {IS_LOCAL && " In the local demo, choose “Organizer” in the “Acting as” menu."}
        </Notice>
      )}

      {data?.approved && (
        <>
          <CreateEventForm />
          <h2 className="mb-3 mt-8 text-lg font-semibold">Your events</h2>
          {data.mine.length === 0 && <Notice>You haven&apos;t created any events yet.</Notice>}
          <div className="grid gap-4">
            {data.mine.map((e) => (
              <EventAdmin key={e.id} event={e} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

function PlatformAdmin() {
  const { send, busy } = useSend();
  const [organizer, setOrganizer] = useState("");
  const valid = isAddress(organizer);

  return (
    <Card className="mb-6">
      <h2 className="font-semibold">Platform: approve organizers</h2>
      <p className="mb-3 text-sm text-muted">Only approved wallets can create events.</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-64 flex-1">
          <Input placeholder="0x… organizer wallet address" value={organizer} onChange={(e) => setOrganizer(e.target.value.trim())} />
        </div>
        <Button disabled={!valid || !!busy} onClick={() => send("Approving organizer", "setOrganizer", [organizer as Address, true])}>
          Approve
        </Button>
        <Button
          variant="danger"
          disabled={!valid || !!busy}
          onClick={() => send("Removing organizer", "setOrganizer", [organizer as Address, false])}
        >
          Remove
        </Button>
      </div>
    </Card>
  );
}

function CreateEventForm() {
  const { send, busy } = useSend();
  const [form, setForm] = useState({ name: "", venue: "", start: "", price: "0.0005", maxTickets: "100", maxPerWallet: "2" });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    let price: bigint;
    try {
      price = parseEther(form.price);
    } catch {
      return;
    }
    const startTime = BigInt(Math.floor(new Date(form.start).getTime() / 1000));
    const ok = await send("Creating event", "createEvent", [
      form.name,
      form.venue,
      startTime,
      price,
      Number(form.maxTickets),
      Number(form.maxPerWallet),
    ]);
    if (ok) setForm({ ...form, name: "", venue: "" });
  }

  return (
    <Card>
      <h2 className="mb-3 font-semibold">Create an event</h2>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Input label="Name" required value={form.name} onChange={set("name")} placeholder="Cup Final" />
        <Input label="Venue" required value={form.venue} onChange={set("venue")} placeholder="City Stadium" />
        <Input label="Starts at" type="datetime-local" required value={form.start} onChange={set("start")} />
        <Input label="Ticket price (ETH, at most 0.001)" required inputMode="decimal" value={form.price} onChange={set("price")} />
        <Input label="Number of tickets" type="number" min={1} required value={form.maxTickets} onChange={set("maxTickets")} />
        <Input
          label="Max tickets per person"
          type="number"
          min={1}
          required
          value={form.maxPerWallet}
          onChange={set("maxPerWallet")}
          hint="Limits bots buying everything in the first sale."
        />
        <div className="sm:col-span-2">
          <Button type="submit" disabled={!!busy}>
            Create event
          </Button>
        </div>
      </form>
    </Card>
  );
}

function EventAdmin({ event: e }: { event: EventWithId & { escrow: bigint } }) {
  const { now } = useChainState();
  const { send, busy } = useSend();
  const [staff, setStaff] = useState("");
  const status = eventStatus(e, now);
  const started = now >= Number(e.startTime);
  const validStaff = isAddress(staff);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{e.name}</h3>
          <p className="text-sm text-muted">
            {e.venue} · {dateTime(e.startTime)} · event #{e.id.toString()}
          </p>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-muted">Sold</dt>
          <dd className="font-medium">
            {e.sold} / {e.maxTickets}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Price</dt>
          <dd className="font-medium">{eth(e.price)}</dd>
        </div>
        <div>
          <dt className="text-muted">{e.fundsReleased ? "Money" : "Held until the event"}</dt>
          <dd className="font-medium">{e.fundsReleased ? "Released ✓" : eth(e.escrow)}</dd>
        </div>
      </dl>

      {!e.cancelled && (
        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <div className="min-w-64 flex-1">
            <Input
              label="Gate staff wallet"
              placeholder="0x… staff wallet address"
              value={staff}
              onChange={(ev) => setStaff(ev.target.value.trim())}
            />
          </div>
          <Button
            variant="secondary"
            disabled={!validStaff || !!busy}
            onClick={() => send("Adding gate staff", "setGateStaff", [e.id, staff as Address, true])}
          >
            Add staff
          </Button>
          <Button
            variant="secondary"
            disabled={!validStaff || !!busy}
            onClick={() => send("Removing gate staff", "setGateStaff", [e.id, staff as Address, false])}
          >
            Remove
          </Button>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {started && !e.cancelled && !e.fundsReleased && (
          <Button disabled={!!busy} onClick={() => send("Releasing ticket money", "releaseFunds", [e.id])}>
            Release ticket money
          </Button>
        )}
        {!started && !e.cancelled && (
          <Button
            variant="danger"
            disabled={!!busy}
            onClick={() => {
              if (confirm(`Cancel "${e.name}"? Every ticket holder will be able to claim a refund. This can't be undone.`)) {
                void send("Cancelling event", "cancelEvent", [e.id]);
              }
            }}
          >
            Cancel event
          </Button>
        )}
      </div>
    </Card>
  );
}
