// Copies what the website needs from this project into web/lib/generated/:
//   - the ABI (the list of contract functions, so the website knows how to call them)
//   - the deployed contract address for each chain
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const contractsRoot = path.resolve(here, "..", "..");
const outDir = path.resolve(contractsRoot, "..", "web", "lib", "generated");
const deploymentsFile = path.join(outDir, "deployments.json");

export async function exportAbi() {
  const artifactPath = path.join(contractsRoot, "artifacts", "contracts", "FairTicket.sol", "FairTicket.json");
  const { abi } = JSON.parse(await readFile(artifactPath, "utf8"));

  await mkdir(outDir, { recursive: true });
  const source =
    "// AUTO-GENERATED from contracts/artifacts. Do not edit by hand.\n" +
    "// Regenerate with: cd contracts && npm run export:web\n\n" +
    `export const fairTicketAbi = ${JSON.stringify(abi, null, 2)} as const;\n`;
  await writeFile(path.join(outDir, "fairTicketAbi.ts"), source);
}

export async function saveDeployment(chainId: number, address: string) {
  let deployments: Record<string, string> = {};
  try {
    deployments = JSON.parse(await readFile(deploymentsFile, "utf8"));
  } catch {
    // first time: no file yet
  }
  deployments[String(chainId)] = address;

  await mkdir(outDir, { recursive: true });
  await writeFile(deploymentsFile, JSON.stringify(deployments, null, 2) + "\n");
}

/** Reads every Ignition deployment (e.g. Base Sepolia) and saves its address for the website. */
export async function exportIgnitionDeployments() {
  const { readdir } = await import("node:fs/promises");
  const dir = path.join(contractsRoot, "ignition", "deployments");
  let folders: string[] = [];
  try {
    folders = await readdir(dir);
  } catch {
    return [];
  }

  const found: Array<{ chainId: number; address: string }> = [];
  for (const folder of folders) {
    const match = /^chain-(\d+)$/.exec(folder);
    if (!match) continue;
    try {
      const addresses = JSON.parse(await readFile(path.join(dir, folder, "deployed_addresses.json"), "utf8"));
      const address = addresses["FairTicketModule#FairTicket"];
      if (address) {
        await saveDeployment(Number(match[1]), address);
        found.push({ chainId: Number(match[1]), address });
      }
    } catch {
      // folder without a finished deployment
    }
  }
  return found;
}
