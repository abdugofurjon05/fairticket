import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

// Deploys FairTicket. The deploying wallet becomes the platform (owner),
// and is also approved as an organizer so you can create demo events right away.
export default buildModule("FairTicketModule", (m) => {
  const fairTicket = m.contract("FairTicket");

  m.call(fairTicket, "setOrganizer", [m.getAccount(0), true]);

  return { fairTicket };
});
