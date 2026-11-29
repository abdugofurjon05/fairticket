// Sets up the LOCAL blockchain for website development:
//   1. deploys FairTicket
//   2. approves the organizer account and creates demo events
//   3. adds the gate staff account to every event
//   4. exports the ABI + address to the website
//
// Usage (with `npx hardhat node` running in another terminal):
//   npm run dev:setup
import { network } from "hardhat";
import { parseEther } from "viem";
import { exportAbi, saveDeployment } from "./lib/web-export.js";

const { viem } = await network.create();
const publicClient = await viem.getPublicClient();
const chainId = await publicClient.getChainId();
if (chainId !== 31337) {
  throw new Error(`dev-setup is only for the local chain (31337), but this is chain ${chainId}.`);
}

// Same order as the "Acting as" menu on the website.
const [platform, organizer, , , , staff] = await viem.getWalletClients();

const fairTicket = await viem.deployContract("FairTicket");
console.log(`FairTicket deployed at ${fairTicket.address}`);
console.log(`Platform (owner):  ${platform.account.address}`);

await fairTicket.write.setOrganizer([organizer.account.address, true]);
console.log(`Organizer approved: ${organizer.account.address}`);

const latest = await publicClient.getBlock();
const DAY = 24n * 60n * 60n;
const demoEvents = [
  // Prices stay at or below 0.001 ETH: the contract rejects anything higher (MAX_PAYMENT).
  { name: "Cup Final", venue: "City Stadium", inDays: 7n, price: "0.0005", max: 500, perWallet: 2 },
  { name: "Derby Night", venue: "Riverside Arena", inDays: 14n, price: "0.001", max: 300, perWallet: 4 },
  { name: "Acoustic Evening", venue: "Old Town Hall", inDays: 3n, price: "0.0002", max: 50, perWallet: 1 },
];

for (const [i, e] of demoEvents.entries()) {
  const startTime = latest.timestamp + e.inDays * DAY;
  await fairTicket.write.createEvent([e.name, e.venue, startTime, parseEther(e.price), e.max, e.perWallet], {
    account: organizer.account,
  });
  await fairTicket.write.setGateStaff([BigInt(i + 1), staff.account.address, true], { account: organizer.account });
  console.log(`Event #${i + 1}: ${e.name} (${e.price} ETH, in ${e.inDays} days)`);
}
console.log(`Gate staff for all events: ${staff.account.address}`);

await exportAbi();
await saveDeployment(chainId, fairTicket.address);
console.log("\nABI and address exported to web/lib/generated/. Start the website with: cd web && npm run dev");
