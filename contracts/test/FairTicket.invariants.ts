// Random-action ("fuzz") test: hundreds of random actions — valid and invalid — and after EVERY
// step we check that the rules always hold. A seeded random generator makes failures reproducible.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { getAddress, parseEther, type Address } from "viem";

const { viem, networkHelpers } = await network.create();
const { time } = networkHelpers;
const publicClient = await viem.getPublicClient();

const ACTIONS = 200;
const MAX_PAYMENT = parseEther("0.001"); // no payment to the contract may be larger than this
const HOUR = 3600n;
const DAY = 24n * HOUR;

function makeRandom(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
  return { chance: (p: number) => next() < p, pick: <T,>(items: readonly T[]) => items.at(Math.floor(next() * items.length)) as T, int: (n: number) => Math.floor(next() * n) };
}

async function setup() {
  const wallets = await viem.getWalletClients();
  const [platform, organizer] = wallets;
  const fans = wallets.slice(2, 8);
  const staff = wallets.at(8)!;
  const stranger = wallets.at(9)!;
  const fairTicket = await viem.deployContract("FairTicket");
  await fairTicket.write.setOrganizer([organizer.account.address, true]);

  const now = BigInt(await time.latest());
  const events = [
    { start: now + 3n * DAY, price: parseEther("0.0005"), max: 6, perWallet: 2 },
    { start: now + 5n * DAY, price: MAX_PAYMENT, max: 5, perWallet: 2 }, // here 110% would exceed the max
    { start: now + 7n * DAY, price: parseEther("0.0002"), max: 4, perWallet: 1 },
  ];
  for (const [i, e] of events.entries()) {
    await fairTicket.write.createEvent([`Event ${i + 1}`, "Venue", e.start, e.price, e.max, e.perWallet], { account: organizer.account });
    await fairTicket.write.setGateStaff([BigInt(i + 1), staff.account.address, true], { account: organizer.account });
  }
  return { fairTicket, platform, organizer, fans, staff, stranger, everyone: wallets.slice(0, 10) };
}

type Ctx = Awaited<ReturnType<typeof setup>>;
type Wallet = Ctx["platform"];

async function sign(ctx: Ctx, signer: Wallet, ticketId: bigint, timestamp: bigint) {
  return signer.signTypedData({
    account: signer.account,
    domain: { name: "FairTicket", version: "1", chainId: await publicClient.getChainId(), verifyingContract: ctx.fairTicket.address },
    types: { CheckIn: [{ name: "ticketId", type: "uint256" }, { name: "timestamp", type: "uint256" }] },
    primaryType: "CheckIn",
    message: { ticketId, timestamp },
  });
}

/** Tries a transaction; a revert is fine (the rules said no), the invariants are checked afterwards. */
async function attempt(fn: () => Promise<unknown>) {
  try {
    await fn();
    return true;
  } catch {
    return false;
  }
}

async function ownerOrNull(ctx: Ctx, id: bigint): Promise<Address | null> {
  try {
    return getAddress(await ctx.fairTicket.read.ownerOf([id]));
  } catch {
    return null; // burned (refunded) or never minted
  }
}

async function checkInvariants(ctx: Ctx, step: number, usedOwners: Map<bigint, Address>, minted: number) {
  const { fairTicket } = ctx;
  const where = `after step ${step}`;
  const eventCount = Number(await fairTicket.read.eventCount());

  // Which event does each existing ticket belong to? (one pass over all ticket ids ever minted)
  const aliveByEvent = new Map<bigint, bigint>();
  for (let t = 1n; t <= BigInt(minted); t++) {
    if ((await ownerOrNull(ctx, t)) === null) continue;
    const ev = (await fairTicket.read.getTicket([t])).eventId;
    aliveByEvent.set(ev, (aliveByEvent.get(ev) ?? 0n) + 1n);
  }

  // 1. Money: the contract holds exactly what it owes (held ticket money + money waiting for withdrawal).
  let owed = 0n;
  for (let id = 1n; id <= BigInt(eventCount); id++) owed += await fairTicket.read.eventEscrow([id]);
  for (const w of ctx.everyone) owed += await fairTicket.read.pendingWithdrawals([w.account.address]);
  const balance = await publicClient.getBalance({ address: fairTicket.address });
  assert.equal(balance, owed, `${where}: contract balance ${balance} != money owed ${owed}`);

  // 2. Per event: never oversold, wallet limits respected, held money matches the tickets that exist.
  let totalAlive = 0n;
  for (let id = 1n; id <= BigInt(eventCount); id++) {
    const e = await fairTicket.read.getEvent([id]);
    assert.ok(e.sold <= e.maxTickets, `${where}: event ${id} oversold`);
    for (const w of ctx.everyone) {
      assert.ok((await fairTicket.read.boughtCount([id, w.account.address])) <= BigInt(e.maxPerWallet), `${where}: wallet limit broken`);
    }
    const alive = aliveByEvent.get(id) ?? 0n;
    totalAlive += alive;
    const escrow = await fairTicket.read.eventEscrow([id]);
    if (e.fundsReleased) assert.equal(escrow, 0n, `${where}: released event ${id} still holds money`);
    else assert.equal(escrow, e.price * alive, `${where}: event ${id} holds ${escrow}, expected ${e.price * alive}`);
    if (!e.cancelled) assert.equal(alive, BigInt(e.sold), `${where}: event ${id} lost a ticket`);
  }
  assert.equal(await fairTicket.read.totalSupply(), totalAlive, `${where}: totalSupply mismatch`);

  // 3. Listings: only unused tickets, price above 0, at most 110% of face value and at most 0.001 ETH.
  for (const t of await fairTicket.read.getListedTickets()) {
    const price = await fairTicket.read.listingPrice([t]);
    assert.ok(price > 0n && price <= (await fairTicket.read.resaleCap([t])), `${where}: listing ${t} breaks the cap`);
    assert.ok(price <= MAX_PAYMENT, `${where}: listing ${t} costs more than 0.001 ETH`);
    assert.equal((await fairTicket.read.getTicket([t])).used, false, `${where}: used ticket ${t} is listed`);
  }

  // 4. A used ticket never changes owner again.
  for (const [t, owner] of usedOwners) {
    const now = await ownerOrNull(ctx, t);
    if (now !== null) assert.equal(now, owner, `${where}: used ticket ${t} moved`);
  }
}

describe("FairTicket invariants (random actions)", () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: ${ACTIONS} random actions never break the money or ticket rules`, async () => {
      const ctx = await setup();
      const { fairTicket, organizer, fans, staff, stranger } = ctx;
      const r = makeRandom(seed);
      const usedOwners = new Map<bigint, Address>();
      const stats = { ok: 0, rejected: 0 };
      const count = (ok: boolean) => (ok ? stats.ok++ : stats.rejected++);

      let minted = 0; // pick existing tickets most of the time, so actions do real work
      for (let step = 1; step <= ACTIONS; step++) {
        const eventId = BigInt(1 + r.int(3));
        const action = r.int(100);
        // Resale actions mostly target tickets that are really for sale.
        const listed = await fairTicket.read.getListedTickets();
        const ticketId =
          action >= 40 && action < 60 && listed.length > 0 && r.chance(0.85)
            ? r.pick(listed)
            : BigInt(1 + r.int(Math.max(minted, 1) + (r.chance(0.1) ? 2 : 0)));
        const fan = r.pick(fans);
        const holder = await ownerOrNull(ctx, ticketId);
        const holderWallet = ctx.everyone.find((w) => getAddress(w.account.address) === holder);

        if (action < 25) {
          // buy, sometimes with a wrong amount
          const price = (await fairTicket.read.getEvent([eventId])).price;
          const ok = await attempt(() => fairTicket.write.buyTicket([eventId], { account: fan.account, value: r.chance(0.85) ? price : price + 1n }));
          if (ok) minted++;
          count(ok);
        } else if (action < 40) {
          // list for resale, by the owner or a random fan, at a random price (sometimes above the cap)
          const seller = r.chance(0.8) && holderWallet ? holderWallet : fan;
          const cap = holder ? await fairTicket.read.resaleCap([ticketId]) : MAX_PAYMENT;
          const price = r.chance(0.8) ? cap - BigInt(r.int(1000)) : cap + 1n + BigInt(r.int(1000)); // mostly within the cap
          count(await attempt(() => fairTicket.write.listForResale([ticketId, price], { account: seller.account })));
        } else if (action < 55) {
          // buy a resale, sometimes paying the wrong amount
          const price = await fairTicket.read.listingPrice([ticketId]);
          count(await attempt(() => fairTicket.write.buyResale([ticketId], { account: fan.account, value: r.chance(0.85) ? price : price + 1n })));
        } else if (action < 60) {
          count(await attempt(() => fairTicket.write.cancelListing([ticketId], { account: (holderWallet ?? fan).account })));
        } else if (action < 72) {
          // gate check-in: real owner's fresh code, someone else's code, an old code, or a non-staff caller
          const now = BigInt(await time.latest());
          const signer = r.chance(0.7) && holderWallet ? holderWallet : fan;
          const timestamp = r.chance(0.85) ? now : now - 600n;
          const caller = r.chance(0.9) ? staff : stranger;
          const ok = await attempt(async () =>
            fairTicket.write.checkIn([ticketId, timestamp, await sign(ctx, signer, ticketId, timestamp)], { account: caller.account }),
          );
          if (ok && holder) usedOwners.set(ticketId, holder);
          count(ok);
        } else if (action < 77) {
          count(await attempt(() => fairTicket.write.claimRefund([ticketId], { account: (holderWallet ?? fan).account })));
        } else if (action < 85) {
          count(await attempt(() => fairTicket.write.withdraw({ account: r.pick(ctx.everyone).account })));
        } else if (action < 89) {
          count(await attempt(() => fairTicket.write.releaseFunds([eventId], { account: fan.account })));
        } else if (action < 91) {
          count(await attempt(() => fairTicket.write.cancelEvent([eventId], { account: (r.chance(0.7) ? organizer : stranger).account })));
        } else if (action < 95) {
          // side deal: the owner tries a normal NFT transfer — must ALWAYS fail
          if (holderWallet) {
            const sent = await attempt(() => fairTicket.write.transferFrom([holderWallet.account.address, fan.account.address, ticketId], { account: holderWallet.account }));
            assert.equal(sent, false, `step ${step}: a normal transfer succeeded`);
          }
        } else if (action < 97) {
          await time.increase(Number(BigInt(1 + r.int(12)) * HOUR)); // time moves forward
        }

        await checkInvariants(ctx, step, usedOwners, minted);
      }
      console.log(`      seed ${seed}: ${stats.ok} actions accepted, ${stats.rejected} rejected by the rules, invariants held after every step`);
      assert.ok(stats.ok >= 25, `too few successful actions (${stats.ok}): the test is not exercising the contract`);
    });
  }
});
