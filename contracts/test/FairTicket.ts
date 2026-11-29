import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { getAddress, parseEther, zeroAddress, type Address } from "viem";

// Start a fresh simulated blockchain for these tests (runs on your computer, costs nothing).
const { viem, networkHelpers } = await network.create();
const { time, loadFixture } = networkHelpers;
const publicClient = await viem.getPublicClient();

const PRICE = parseEther("0.0005"); //      face value of a ticket
const CAP = parseEther("0.00055"); //       110% of face value = highest allowed resale price
const MAX_PAYMENT = parseEther("0.001"); // no payment to the contract may be larger than this
const HOUR = 60n * 60n;
const DAY = 24n * HOUR;

// Fee helpers (same math as the contract).
const pct = (amount: bigint, bps: bigint) => (amount * bps) / 10_000n;

/** Fresh contract + one event, created before every test. */
async function deployFixture() {
  const [platform, organizer, alice, bob, carol, staff, stranger] = await viem.getWalletClients();

  // Account 0 (platform) deploys, so it becomes the contract owner.
  const fairTicket = await viem.deployContract("FairTicket");
  await fairTicket.write.setOrganizer([organizer.account.address, true]);

  const startTime = BigInt(await time.latest()) + 7n * DAY; // event is one week from now
  await fairTicket.write.createEvent(["Cup Final", "City Stadium", startTime, PRICE, 100, 2], {
    account: organizer.account,
  });
  await fairTicket.write.setGateStaff([1n, staff.account.address, true], { account: organizer.account });

  return { fairTicket, platform, organizer, alice, bob, carol, staff, stranger, startTime };
}

type Fixture = Awaited<ReturnType<typeof deployFixture>>;
type Wallet = Fixture["alice"];

/** What the fan's phone does every 30 seconds: sign "ticket X at time T" with the wallet. */
async function signQr(fairTicket: Fixture["fairTicket"], signer: Wallet, ticketId: bigint, timestamp: bigint, verifyingContract?: Address) {
  return signer.signTypedData({
    account: signer.account,
    domain: {
      name: "FairTicket",
      version: "1",
      chainId: await publicClient.getChainId(),
      verifyingContract: verifyingContract ?? fairTicket.address,
    },
    types: {
      CheckIn: [
        { name: "ticketId", type: "uint256" },
        { name: "timestamp", type: "uint256" },
      ],
    },
    primaryType: "CheckIn",
    message: { ticketId, timestamp },
  });
}

/** A fresh QR code made right now. */
async function freshQr(fairTicket: Fixture["fairTicket"], signer: Wallet, ticketId: bigint) {
  const timestamp = BigInt(await time.latest());
  const signature = await signQr(fairTicket, signer, ticketId, timestamp);
  return [ticketId, timestamp, signature] as const;
}

describe("FairTicket", () => {
  // ────────────────────────────────────────────────────────────────────
  describe("Setup", () => {
    it("only the platform can approve organizers", async () => {
      const { fairTicket, stranger } = await loadFixture(deployFixture);
      await viem.assertions.revertWithCustomError(
        fairTicket.write.setOrganizer([stranger.account.address, true], { account: stranger.account }),
        fairTicket,
        "OwnableUnauthorizedAccount",
      );
    });

    it("only approved organizers can create events (no fake matches)", async () => {
      const { fairTicket, stranger, startTime } = await loadFixture(deployFixture);
      await viem.assertions.revertWithCustomError(
        fairTicket.write.createEvent(["Fake Final", "Nowhere", startTime, PRICE, 100, 2], { account: stranger.account }),
        fairTicket,
        "NotApprovedOrganizer",
      );
    });

    it("rejects an event that starts in the past", async () => {
      const { fairTicket, organizer } = await loadFixture(deployFixture);
      const past = BigInt(await time.latest()) - 1n;
      await viem.assertions.revertWithCustomError(
        fairTicket.write.createEvent(["Old Match", "Stadium", past, PRICE, 100, 2], { account: organizer.account }),
        fairTicket,
        "InvalidEventDetails",
      );
    });
  });

  // ────────────────────────────────────────────────────────────────────
  describe("Buying", () => {
    it("fan buys a ticket; the money is held by the contract until the event", async () => {
      const { fairTicket, alice } = await loadFixture(deployFixture);

      await viem.assertions.emitWithArgs(
        fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE }),
        fairTicket,
        "TicketBought",
        [1n, 1n, getAddress(alice.account.address), PRICE],
      );

      assert.equal(await fairTicket.read.ownerOf([1n]), getAddress(alice.account.address));
      assert.equal(await fairTicket.read.eventEscrow([1n]), PRICE);
      assert.equal((await fairTicket.read.getEvent([1n])).sold, 1);
    });

    it("rejects the wrong payment amount", async () => {
      const { fairTicket, alice } = await loadFixture(deployFixture);
      await viem.assertions.revertWithCustomErrorWithArgs(
        fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE - 1n }),
        fairTicket,
        "WrongPayment",
        [PRICE, PRICE - 1n],
      );
    });

    it("a wallet can't buy more than the per-wallet limit (anti-bot)", async () => {
      const { fairTicket, alice } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await viem.assertions.revertWithCustomError(
        fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE }),
        fairTicket,
        "WalletLimitReached",
      );
    });

    it("stops selling when sold out", async () => {
      const { fairTicket, organizer, alice, bob, startTime } = await loadFixture(deployFixture);
      await fairTicket.write.createEvent(["Small Gig", "Club", startTime, PRICE, 1, 1], { account: organizer.account });
      await fairTicket.write.buyTicket([2n], { account: alice.account, value: PRICE });
      await viem.assertions.revertWithCustomError(
        fairTicket.write.buyTicket([2n], { account: bob.account, value: PRICE }),
        fairTicket,
        "SoldOut",
      );
    });

    it("stops selling once the event has started", async () => {
      const { fairTicket, alice, startTime } = await loadFixture(deployFixture);
      await time.increaseTo(startTime);
      await viem.assertions.revertWithCustomError(
        fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE }),
        fairTicket,
        "EventAlreadyStarted",
      );
    });
  });

  // ────────────────────────────────────────────────────────────────────
  describe("No side deals: tickets only move through the contract", () => {
    it("blocks normal NFT transfers and approvals", async () => {
      const { fairTicket, alice, bob } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      const [a, b] = [alice.account.address, bob.account.address];

      await viem.assertions.revertWithCustomError(
        fairTicket.write.transferFrom([a, b, 1n], { account: alice.account }),
        fairTicket,
        "TransfersDisabled",
      );
      await viem.assertions.revertWithCustomError(
        fairTicket.write.safeTransferFrom([a, b, 1n], { account: alice.account }),
        fairTicket,
        "TransfersDisabled",
      );
      await viem.assertions.revertWithCustomError(fairTicket.read.approve([b, 1n]), fairTicket, "TransfersDisabled");
      await viem.assertions.revertWithCustomError(fairTicket.read.setApprovalForAll([b, true]), fairTicket, "TransfersDisabled");
    });
  });

  // ────────────────────────────────────────────────────────────────────
  describe("Resale", () => {
    it("can't list above 110% of face value", async () => {
      const { fairTicket, alice } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await viem.assertions.revertWithCustomErrorWithArgs(
        fairTicket.write.listForResale([1n, CAP + 1n], { account: alice.account }),
        fairTicket,
        "PriceAboveCap",
        [CAP],
      );
    });

    it("only the owner can list a ticket", async () => {
      const { fairTicket, alice, bob } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await viem.assertions.revertWithCustomError(
        fairTicket.write.listForResale([1n, PRICE], { account: bob.account }),
        fairTicket,
        "NotTicketOwner",
      );
    });

    it("resale at the cap: one transaction pays everyone and moves the ticket", async () => {
      const { fairTicket, platform, organizer, alice, bob } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.listForResale([1n, CAP], { account: alice.account });
      assert.deepEqual(await fairTicket.read.getListedTickets(), [1n]);

      await viem.assertions.emitWithArgs(
        fairTicket.write.buyResale([1n], { account: bob.account, value: CAP }),
        fairTicket,
        "TicketResold",
        [1n, getAddress(alice.account.address), getAddress(bob.account.address), CAP],
      );

      const platformFee = pct(CAP, 200n); //  2%
      const organizerFee = pct(CAP, 500n); // 5%
      assert.equal(await fairTicket.read.ownerOf([1n]), getAddress(bob.account.address));
      assert.equal(await fairTicket.read.pendingWithdrawals([alice.account.address]), CAP - platformFee - organizerFee);
      assert.equal(await fairTicket.read.pendingWithdrawals([organizer.account.address]), organizerFee);
      assert.equal(await fairTicket.read.pendingWithdrawals([platform.account.address]), platformFee);
      assert.deepEqual(await fairTicket.read.getListedTickets(), []);
    });

    it("the same ticket can't be sold twice", async () => {
      const { fairTicket, alice, bob, carol } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.listForResale([1n, PRICE], { account: alice.account });
      await fairTicket.write.buyResale([1n], { account: bob.account, value: PRICE });

      // Carol tries to buy the same ticket: it's no longer for sale.
      await viem.assertions.revertWithCustomError(
        fairTicket.write.buyResale([1n], { account: carol.account, value: PRICE }),
        fairTicket,
        "NotListed",
      );
      // Alice tries to sell it again: she doesn't own it anymore.
      await viem.assertions.revertWithCustomError(
        fairTicket.write.listForResale([1n, PRICE], { account: alice.account }),
        fairTicket,
        "NotTicketOwner",
      );
    });

    it("protects the buyer if the seller raises the price at the last moment", async () => {
      const { fairTicket, alice, bob } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.listForResale([1n, PRICE], { account: alice.account });
      await fairTicket.write.listForResale([1n, CAP], { account: alice.account }); // price changed

      await viem.assertions.revertWithCustomErrorWithArgs(
        fairTicket.write.buyResale([1n], { account: bob.account, value: PRICE }),
        fairTicket,
        "WrongPayment",
        [CAP, PRICE],
      );
    });

    it("seller can cancel a listing", async () => {
      const { fairTicket, alice, bob } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.listForResale([1n, PRICE], { account: alice.account });
      await fairTicket.write.cancelListing([1n], { account: alice.account });

      assert.equal(await fairTicket.read.listingPrice([1n]), 0n);
      await viem.assertions.revertWithCustomError(
        fairTicket.write.buyResale([1n], { account: bob.account, value: PRICE }),
        fairTicket,
        "NotListed",
      );
    });

    it("can't buy your own listing", async () => {
      const { fairTicket, alice } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.listForResale([1n, PRICE], { account: alice.account });
      await viem.assertions.revertWithCustomError(
        fairTicket.write.buyResale([1n], { account: alice.account, value: PRICE }),
        fairTicket,
        "CannotBuyOwnTicket",
      );
    });

    it("resale closes 1 hour before the event", async () => {
      const { fairTicket, alice, bob, startTime } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.listForResale([1n, PRICE], { account: alice.account });

      await time.increaseTo(startTime - HOUR);
      assert.equal(await fairTicket.read.isResaleOpen([1n]), false);

      await viem.assertions.revertWithCustomError(
        fairTicket.write.buyResale([1n], { account: bob.account, value: PRICE }),
        fairTicket,
        "ResaleClosed",
      );
      await viem.assertions.revertWithCustomError(
        fairTicket.write.listForResale([2n, PRICE], { account: alice.account }),
        fairTicket,
        "ResaleClosed",
      );
    });
  });

  // ────────────────────────────────────────────────────────────────────
  describe("Small payments only: nothing above 0.001 ETH", () => {
    it("an event can't be priced above 0.001 ETH", async () => {
      const { fairTicket, organizer, startTime } = await loadFixture(deployFixture);
      assert.equal(await fairTicket.read.MAX_PAYMENT(), MAX_PAYMENT);

      await viem.assertions.revertWithCustomErrorWithArgs(
        fairTicket.write.createEvent(["Expensive Final", "Stadium", startTime, MAX_PAYMENT + 1n, 100, 2], {
          account: organizer.account,
        }),
        fairTicket,
        "PriceAboveMax",
        [MAX_PAYMENT],
      );

      // Exactly 0.001 ETH is allowed.
      await fairTicket.write.createEvent(["Final", "Stadium", startTime, MAX_PAYMENT, 100, 2], { account: organizer.account });
      assert.equal((await fairTicket.read.getEvent([2n])).price, MAX_PAYMENT);
    });

    it("resale never goes above 0.001 ETH, even where 110% of face value would", async () => {
      const { fairTicket, organizer, alice, bob, startTime } = await loadFixture(deployFixture);
      await fairTicket.write.createEvent(["Final", "Stadium", startTime, MAX_PAYMENT, 100, 2], { account: organizer.account });
      await fairTicket.write.buyTicket([2n], { account: alice.account, value: MAX_PAYMENT }); // ticket 1

      // 110% of 0.001 ETH would be 0.0011 ETH; the cap stops at 0.001 ETH.
      assert.equal(await fairTicket.read.resaleCap([1n]), MAX_PAYMENT);
      await viem.assertions.revertWithCustomErrorWithArgs(
        fairTicket.write.listForResale([1n, MAX_PAYMENT + 1n], { account: alice.account }),
        fairTicket,
        "PriceAboveCap",
        [MAX_PAYMENT],
      );

      await fairTicket.write.listForResale([1n, MAX_PAYMENT], { account: alice.account });
      await fairTicket.write.buyResale([1n], { account: bob.account, value: MAX_PAYMENT });
      assert.equal(await fairTicket.read.ownerOf([1n]), getAddress(bob.account.address));
    });
  });

  // ────────────────────────────────────────────────────────────────────
  describe("Gate check-in", () => {
    it("the real owner with a fresh QR code gets in", async () => {
      const { fairTicket, alice, staff } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });

      await viem.assertions.emitWithArgs(
        fairTicket.write.checkIn(await freshQr(fairTicket, alice, 1n), { account: staff.account }),
        fairTicket,
        "CheckedIn",
        [1n, 1n, getAddress(staff.account.address)],
      );
      assert.equal((await fairTicket.read.getTicket([1n])).used, true);
    });

    it("a second scan of the same ticket is rejected", async () => {
      const { fairTicket, alice, staff } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.checkIn(await freshQr(fairTicket, alice, 1n), { account: staff.account });

      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn(await freshQr(fairTicket, alice, 1n), { account: staff.account }),
        fairTicket,
        "TicketAlreadyUsed",
      );
    });

    it("a screenshot (QR code older than 2 minutes) is rejected", async () => {
      const { fairTicket, alice, staff } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      const screenshot = await freshQr(fairTicket, alice, 1n);

      await time.increase(121);
      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn(screenshot, { account: staff.account }),
        fairTicket,
        "QrCodeExpired",
      );
    });

    it("a QR code signed by someone else is rejected", async () => {
      const { fairTicket, alice, stranger, staff } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });

      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn(await freshQr(fairTicket, stranger, 1n), { account: staff.account }),
        fairTicket,
        "NotSignedByOwner",
      );
    });

    it("a QR code made for a different contract doesn't work here", async () => {
      const { fairTicket, alice, staff } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      const timestamp = BigInt(await time.latest());
      const signature = await signQr(fairTicket, alice, 1n, timestamp, "0x000000000000000000000000000000000000dEaD");

      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn([1n, timestamp, signature], { account: staff.account }),
        fairTicket,
        "NotSignedByOwner",
      );
    });

    it("after a resale, the old owner is rejected and the new owner gets in", async () => {
      const { fairTicket, alice, bob, staff } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.listForResale([1n, PRICE], { account: alice.account });
      await fairTicket.write.buyResale([1n], { account: bob.account, value: PRICE });

      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn(await freshQr(fairTicket, alice, 1n), { account: staff.account }),
        fairTicket,
        "NotSignedByOwner",
      );
      await fairTicket.write.checkIn(await freshQr(fairTicket, bob, 1n), { account: staff.account });
      assert.equal((await fairTicket.read.getTicket([1n])).used, true);
    });

    it("only staff of this event can check tickets in", async () => {
      const { fairTicket, organizer, alice, staff, stranger } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });

      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn(await freshQr(fairTicket, alice, 1n), { account: stranger.account }),
        fairTicket,
        "NotGateStaff",
      );

      // The organizer removes the staff member: they can't scan anymore.
      await fairTicket.write.setGateStaff([1n, staff.account.address, false], { account: organizer.account });
      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn(await freshQr(fairTicket, alice, 1n), { account: staff.account }),
        fairTicket,
        "NotGateStaff",
      );
    });

    it("checking in removes the ticket from the resale market, and it can't be listed again", async () => {
      const { fairTicket, alice, staff } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.listForResale([1n, PRICE], { account: alice.account });
      await fairTicket.write.checkIn(await freshQr(fairTicket, alice, 1n), { account: staff.account });

      assert.deepEqual(await fairTicket.read.getListedTickets(), []);
      await viem.assertions.revertWithCustomError(
        fairTicket.write.listForResale([1n, PRICE], { account: alice.account }),
        fairTicket,
        "TicketAlreadyUsed",
      );
    });

    it("tickets expire 1 day after the event starts", async () => {
      const { fairTicket, alice, staff, startTime } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await time.increaseTo(startTime + DAY + 1n);

      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn(await freshQr(fairTicket, alice, 1n), { account: staff.account }),
        fairTicket,
        "TicketExpired",
      );
    });
  });

  // ────────────────────────────────────────────────────────────────────
  describe("Money: held funds, refunds, withdraw", () => {
    it("after the event starts, held money goes 98% to the organizer and 2% to the platform", async () => {
      const { fairTicket, platform, organizer, alice, bob, stranger, startTime } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.buyTicket([1n], { account: bob.account, value: PRICE });
      const total = 2n * PRICE;

      await viem.assertions.revertWithCustomError(
        fairTicket.write.releaseFunds([1n], { account: stranger.account }),
        fairTicket,
        "EventNotStarted",
      );

      await time.increaseTo(startTime);
      await fairTicket.write.releaseFunds([1n], { account: stranger.account }); // anyone can trigger it

      assert.equal(await fairTicket.read.eventEscrow([1n]), 0n);
      assert.equal(await fairTicket.read.pendingWithdrawals([organizer.account.address]), total - pct(total, 200n));
      assert.equal(await fairTicket.read.pendingWithdrawals([platform.account.address]), pct(total, 200n));

      await viem.assertions.revertWithCustomError(
        fairTicket.write.releaseFunds([1n], { account: stranger.account }),
        fairTicket,
        "FundsAlreadyReleased",
      );
    });

    it("organizer withdraws their money to their wallet", async () => {
      const { fairTicket, organizer, alice, startTime } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await time.increaseTo(startTime);
      await fairTicket.write.releaseFunds([1n]);
      const owed = PRICE - pct(PRICE, 200n);

      await viem.assertions.balancesHaveChanged(fairTicket.write.withdraw({ account: organizer.account }), [
        { address: organizer.account.address, amount: owed },
      ]);
      await viem.assertions.revertWithCustomError(
        fairTicket.write.withdraw({ account: organizer.account }),
        fairTicket,
        "NothingToWithdraw",
      );
    });

    it("cancelled event: every holder gets a refund and the ticket is destroyed", async () => {
      const { fairTicket, organizer, alice, bob, staff } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE }); // ticket 1
      await fairTicket.write.buyTicket([1n], { account: bob.account, value: PRICE }); //   ticket 2

      await viem.assertions.emitWithArgs(
        fairTicket.write.cancelEvent([1n], { account: organizer.account }),
        fairTicket,
        "EventCancelled",
        [1n],
      );

      // Nothing works for a cancelled event...
      await viem.assertions.revertWithCustomError(
        fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE }),
        fairTicket,
        "EventIsCancelled",
      );
      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn(await freshQr(fairTicket, bob, 2n), { account: staff.account }),
        fairTicket,
        "EventIsCancelled",
      );
      await viem.assertions.revertWithCustomError(fairTicket.write.releaseFunds([1n]), fairTicket, "EventIsCancelled");

      // ...except refunds.
      await fairTicket.write.claimRefund([1n], { account: alice.account });
      assert.equal(await fairTicket.read.pendingWithdrawals([alice.account.address]), PRICE);
      assert.equal(await fairTicket.read.eventEscrow([1n]), PRICE); // Bob's money still waiting for him

      // The refunded ticket no longer exists, so it can't be refunded twice.
      await viem.assertions.revertWithCustomError(
        fairTicket.write.claimRefund([1n], { account: alice.account }),
        fairTicket,
        "ERC721NonexistentToken",
      );
    });

    it("after a resale, the refund goes to the current holder", async () => {
      const { fairTicket, organizer, alice, bob } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await fairTicket.write.listForResale([1n, CAP], { account: alice.account });
      await fairTicket.write.buyResale([1n], { account: bob.account, value: CAP });
      await fairTicket.write.cancelEvent([1n], { account: organizer.account });

      await viem.assertions.revertWithCustomError(
        fairTicket.write.claimRefund([1n], { account: alice.account }),
        fairTicket,
        "NotTicketOwner",
      );
      await fairTicket.write.claimRefund([1n], { account: bob.account });
      assert.equal(await fairTicket.read.pendingWithdrawals([bob.account.address]), PRICE); // face value
    });

    it("only the organizer or the platform can cancel, and only before the start", async () => {
      const { fairTicket, platform, stranger, startTime } = await loadFixture(deployFixture);
      await viem.assertions.revertWithCustomError(
        fairTicket.write.cancelEvent([1n], { account: stranger.account }),
        fairTicket,
        "NotEventOrganizer",
      );

      await time.increaseTo(startTime);
      await viem.assertions.revertWithCustomError(
        fairTicket.write.cancelEvent([1n], { account: platform.account }),
        fairTicket,
        "EventAlreadyStarted",
      );
    });

    it("refunds aren't possible for an event that wasn't cancelled", async () => {
      const { fairTicket, alice } = await loadFixture(deployFixture);
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });
      await viem.assertions.revertWithCustomError(
        fairTicket.write.claimRefund([1n], { account: alice.account }),
        fairTicket,
        "EventNotCancelled",
      );
    });
  });

  // ────────────────────────────────────────────────────────────────────
  describe("Live demo story", () => {
    it("buy → screenshot rejected → scalping blocked → fair resale → old owner rejected → new owner enters", async () => {
      const { fairTicket, alice, bob, staff } = await loadFixture(deployFixture);

      // 1. Alice buys a ticket.
      await fairTicket.write.buyTicket([1n], { account: alice.account, value: PRICE });

      // 2. Someone tries to enter with a screenshot of Alice's QR code: rejected.
      const screenshot = await freshQr(fairTicket, alice, 1n);
      await time.increase(5 * 60);
      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn(screenshot, { account: staff.account }),
        fairTicket,
        "QrCodeExpired",
      );

      // 3. Alice tries to resell for 3x the price: blocked.
      await viem.assertions.revertWithCustomError(
        fairTicket.write.listForResale([1n, 3n * PRICE], { account: alice.account }),
        fairTicket,
        "PriceAboveCap",
      );

      // 4. Alice resells at a fair price, Bob buys.
      await fairTicket.write.listForResale([1n, CAP], { account: alice.account });
      await fairTicket.write.buyResale([1n], { account: bob.account, value: CAP });

      // 5. Alice tries to enter with the ticket she sold: rejected.
      await viem.assertions.revertWithCustomError(
        fairTicket.write.checkIn(await freshQr(fairTicket, alice, 1n), { account: staff.account }),
        fairTicket,
        "NotSignedByOwner",
      );

      // 6. Bob, the real owner, enters.
      await fairTicket.write.checkIn(await freshQr(fairTicket, bob, 1n), { account: staff.account });
      assert.equal((await fairTicket.read.getTicket([1n])).used, true);
      assert.notEqual(await fairTicket.read.ownerOf([1n]), zeroAddress);
    });
  });
});
