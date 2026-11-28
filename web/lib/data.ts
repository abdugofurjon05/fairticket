// Reading helpers shared by several pages.
import { read, type EventInfo } from "./contract";

export type EventWithId = EventInfo & { id: bigint };

/** All events: reads eventCount, then getEvent(1), getEvent(2), ... */
export async function loadEvents(): Promise<EventWithId[]> {
  const count = await read("eventCount");
  const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i + 1));
  const events = await Promise.all(ids.map((id) => read("getEvent", [id])));
  return events.map((e, i) => ({ ...e, id: ids[i] }));
}

export type EventStatus = { label: string; tone: "ok" | "bad" | "warn" | "muted"; onSale: boolean };

export function eventStatus(e: EventInfo, now: number): EventStatus {
  if (e.cancelled) return { label: "Cancelled", tone: "bad", onSale: false };
  if (now >= Number(e.startTime)) return { label: "Started", tone: "muted", onSale: false };
  if (e.sold >= e.maxTickets) return { label: "Sold out", tone: "warn", onSale: false };
  return { label: "On sale", tone: "ok", onSale: true };
}
