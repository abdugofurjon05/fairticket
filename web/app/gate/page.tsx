"use client";
// GATE: staff scan the fan's QR code. The contract decides: green (welcome) or red (rejected).
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Button, Card, Input, Loading, Notice, PageTitle } from "@/components/ui";
import { CONTRACT_ADDRESS, IS_LOCAL } from "@/lib/config";
import { fairTicketAbi, publicClient, read } from "@/lib/contract";
import { loadEvents } from "@/lib/data";
import { friendlyError, revertName } from "@/lib/errors";
import { useChainData } from "@/lib/hooks";
import { parseEntryQr } from "@/lib/qr";
import { useWallet } from "@/lib/wallet";

// The camera scanner only works in the browser, so it's never rendered on the server.
const Scanner = dynamic(() => import("@yudiel/react-qr-scanner").then((m) => m.Scanner), { ssr: false });

// What the staff sees for each reason the contract can reject a ticket.
const REJECTIONS: Record<string, { title: string; detail: string }> = {
  QrCodeExpired: { title: "QR code expired", detail: "Old code or screenshot. Ask the fan to open a fresh code on their phone." },
  NotSignedByOwner: { title: "Not the owner", detail: "This code wasn't made by the ticket's current owner. Copied or already resold." },
  TicketAlreadyUsed: { title: "Already used", detail: "This ticket has already entered." },
  NotGateStaff: { title: "Not authorized", detail: "This wallet isn't gate staff for this ticket's event." },
  EventIsCancelled: { title: "Event cancelled", detail: "Tickets for this event can't be used." },
  TicketExpired: { title: "Ticket expired", detail: "This event is over." },
  ERC721NonexistentToken: { title: "Unknown ticket", detail: "This ticket doesn't exist (or it was refunded)." },
};

type Result = { ok: boolean; title: string; detail: string };

export default function GatePage() {
  const { address, walletClient } = useWallet();
  const [selectedId, setSelectedId] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [processing, setProcessing] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [manual, setManual] = useState("");
  const [entries, setEntries] = useState(0);

  // Events where this wallet is gate staff.
  const { data: staffEvents, loaded } = useChainData(async () => {
    if (!address) return [];
    const events = await loadEvents();
    const allowed = await Promise.all(events.map((e) => read("isGateStaff", [e.id, address])));
    return events.filter((e, i) => allowed[i] && !e.cancelled);
  }, [address]);

  const selected = staffEvents?.find((e) => e.id.toString() === selectedId) ?? staffEvents?.[0];

  // After showing a result for a few seconds, get ready for the next fan.
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 6000);
    return () => clearTimeout(timer);
  }, [result]);

  async function check(raw: string) {
    if (processing || result || !walletClient || !address || !CONTRACT_ADDRESS || !selected) return;
    const qr = parseEntryQr(raw);
    if (!qr) {
      setResult({ ok: false, title: "Not a FairTicket code", detail: "This QR code isn't a ticket." });
      return;
    }

    setProcessing(true);
    try {
      // 1. Is this ticket for the event this gate is scanning? (free read)
      const ticket = await read("getTicket", [qr.ticketId]);
      if (ticket.eventId !== selected.id) {
        setResult({ ok: false, title: "Wrong event", detail: `Ticket #${qr.ticketId} is for a different event.` });
        return;
      }

      // 2. Dry run (free): the contract runs ALL its checks without saving anything:
      //    staff? not used? code fresh? signed by the current owner?
      const { request } = await publicClient.simulateContract({
        address: CONTRACT_ADDRESS,
        abi: fairTicketAbi,
        functionName: "checkIn",
        args: [qr.ticketId, qr.timestamp, qr.signature],
        account: address,
      });

      // 3. Real transaction: marks the ticket as used, forever.
      //    We wait for the blockchain to confirm, so two gates can never let the same ticket in.
      const hash = await walletClient.writeContract(request);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("The check-in transaction failed.");

      setEntries((n) => n + 1);
      setResult({ ok: true, title: "Welcome!", detail: `Ticket #${qr.ticketId} · ${selected.name}` });
      setManual("");
    } catch (error) {
      const name = revertName(error);
      const rejection = name ? REJECTIONS[name] : undefined;
      setResult({ ok: false, title: rejection?.title ?? "Rejected", detail: rejection?.detail ?? friendlyError(error) });
    } finally {
      setProcessing(false);
    }
  }

  if (!address) return <Notice>Connect the staff wallet first.</Notice>;

  return (
    <>
      <PageTitle title="Gate" subtitle="Scan the QR code on the fan's phone. The blockchain checks that the person holding it owns the ticket." />
      {!loaded && <Loading />}
      {loaded && staffEvents?.length === 0 && (
        <Notice>
          This wallet isn&apos;t gate staff for any event. The organizer adds staff on the Organizer page.
          {IS_LOCAL && " In the local demo, choose “Gate staff” in the “Acting as” menu."}
        </Notice>
      )}

      {selected && staffEvents && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <label className="mb-4 block text-sm">
              <span className="mb-1 block font-medium">Event</span>
              <select
                value={selected.id.toString()}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-fg"
              >
                {staffEvents.map((e) => (
                  <option key={e.id} value={e.id.toString()}>
                    {e.name} ({e.venue})
                  </option>
                ))}
              </select>
            </label>

            {cameraOn ? (
              <div className="overflow-hidden rounded-lg">
                <Scanner
                  onScan={(codes) => codes[0] && void check(codes[0].rawValue)}
                  onError={() => setCameraOn(false)}
                  paused={processing || !!result}
                  formats={["qr_code"]}
                  sound={false}
                />
              </div>
            ) : (
              <Button className="w-full py-3" onClick={() => setCameraOn(true)}>
                Start camera
              </Button>
            )}

            <form
              className="mt-4 flex items-end gap-2 border-t border-line pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                void check(manual);
              }}
            >
              <div className="flex-1">
                <Input
                  label="No camera? Paste the code"
                  value={manual}
                  onChange={(e) => setManual(e.target.value)}
                  placeholder="FT1:…"
                  hint="On the fan's ticket, press “Copy code”."
                />
              </div>
              <Button type="submit" variant="secondary" disabled={!manual || processing} className="mb-5">
                Check
              </Button>
            </form>
            <p className="text-xs text-muted">Entries at this gate: {entries}</p>
          </Card>

          <ResultPanel processing={processing} result={result} onNext={() => setResult(null)} />
        </div>
      )}
    </>
  );
}

function ResultPanel({ processing, result, onNext }: { processing: boolean; result: Result | null; onNext: () => void }) {
  // On phones the result goes ABOVE the scanner (order-first) so staff see it without scrolling.
  if (processing) {
    return (
      <div className="order-first flex min-h-64 flex-col items-center justify-center rounded-xl border border-line bg-card p-6 text-center lg:order-none">
        <span className="mb-3 inline-block size-3 animate-pulse rounded-full bg-accent" />
        <p className="font-medium">Checking on the blockchain…</p>
      </div>
    );
  }
  if (!result) {
    return (
      <div className="hidden min-h-64 items-center justify-center rounded-xl border border-dashed border-line p-6 text-center text-muted lg:flex">
        Ready to scan
      </div>
    );
  }
  return (
    <div
      role="status"
      className={`order-first flex min-h-64 flex-col items-center justify-center rounded-xl p-6 text-center text-white lg:order-none ${result.ok ? "bg-green-600" : "bg-red-600"}`}
    >
      <p className="text-6xl font-bold">{result.ok ? "✓" : "✗"}</p>
      <p className="mt-2 text-2xl font-semibold">{result.title}</p>
      <p className="mt-1 max-w-sm text-sm opacity-90">{result.detail}</p>
      <Button variant="secondary" className="mt-5" onClick={onNext}>
        Scan next
      </Button>
    </div>
  );
}
