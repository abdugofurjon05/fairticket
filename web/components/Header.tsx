"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useChainState } from "@/lib/chain-state";
import { IS_LOCAL, LOCAL_ROLES } from "@/lib/config";
import { friendlyError } from "@/lib/errors";
import { shortAddress } from "@/lib/format";
import { useWallet } from "@/lib/wallet";
import { useToast } from "./Toast";
import { Button } from "./ui";

const LINKS = [
  { href: "/", label: "Events" },
  { href: "/tickets", label: "My tickets" },
  { href: "/resale", label: "Resale" },
  { href: "/organizer", label: "Organizer" },
  { href: "/gate", label: "Gate" },
];

export function Header() {
  const pathname = usePathname();
  const { rpcError } = useChainState();

  return (
    <header className="border-b border-line bg-card">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          Fair<span className="text-accent">Ticket</span>
        </Link>
        <WalletButton />
      </div>
      <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 pb-2 text-sm">
        {LINKS.map((link) => {
          const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 ${active ? "bg-bg font-medium text-fg" : "text-muted hover:text-fg"}`}
            >
              {link.label}
            </Link>
          );
        })}
      </nav>
      {rpcError && (
        <p className="border-t border-bad/40 bg-bad/10 px-4 py-2 text-center text-sm text-bad">
          {rpcError} {IS_LOCAL && "Start it with: cd contracts && npm run node"}
        </p>
      )}
    </header>
  );
}

function WalletButton() {
  const { address, localAccounts, localIndex, selectLocalAccount, connect, disconnect, hasBrowserWallet } = useWallet();
  const toast = useToast();

  // Local demo: pick which test account (role) this browser tab acts as.
  if (IS_LOCAL) {
    if (localAccounts.length === 0) return null;
    return (
      <label className="flex items-center gap-2 text-sm">
        <span className="text-muted">Acting as</span>
        <select
          value={localIndex}
          onChange={(e) => selectLocalAccount(Number(e.target.value))}
          className="rounded-lg border border-line bg-bg px-2 py-1.5 text-fg"
        >
          {localAccounts.map((account, i) => (
            <option key={account} value={i}>
              {LOCAL_ROLES[i]} · {shortAddress(account)}
            </option>
          ))}
        </select>
      </label>
    );
  }

  // Testnet: a real browser wallet.
  if (address) {
    return (
      <div className="flex items-center gap-2 text-sm">
        <span className="rounded-lg border border-line px-2 py-1.5 font-mono">{shortAddress(address)}</span>
        <Button variant="secondary" onClick={disconnect}>
          Disconnect
        </Button>
      </div>
    );
  }
  return (
    <Button
      onClick={() => connect().catch((e) => toast.show("error", friendlyError(e)))}
      title={hasBrowserWallet ? undefined : "Needs a browser wallet such as MetaMask"}
    >
      Connect wallet
    </Button>
  );
}
