// Exports the ABI and every Ignition deployment address (e.g. Base Sepolia) to the website.
// Run after deploying: npm run export:web
import { exportAbi, exportIgnitionDeployments } from "./lib/web-export.js";

await exportAbi();
const found = await exportIgnitionDeployments();
console.log("ABI exported to web/lib/generated/fairTicketAbi.ts");
for (const d of found) console.log(`Chain ${d.chainId}: ${d.address}`);
