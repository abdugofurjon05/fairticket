"use client";
// The entry QR code shown on the fan's phone.
//
// With a browser wallet (MetaMask) every new code needs one signature, so codes are only made
// when the fan clicks a button. Never automatically: a wallet popup should never appear by surprise.
// With the local test accounts signing is silent, so the code refreshes by itself every 30 seconds.
import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "react-qr-code";
import { useChainState } from "@/lib/chain-state";
import { friendlyError } from "@/lib/errors";
import { QR_REFRESH_SECONDS, QR_VALIDITY_SECONDS, signEntryQr } from "@/lib/qr";
import { useWallet } from "@/lib/wallet";
import { Button } from "./ui";

export function TicketQr({ ticketId }: { ticketId: bigint }) {
  const { walletClient, address, signsSilently } = useWallet();
  const { now, getChainNow } = useChainState();
  const [qr, setQr] = useState<{ text: string; createdAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [copied, setCopied] = useState(false);

  // Ignore results that arrive after this component is gone.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const makeCode = useCallback(async () => {
    if (!walletClient || !address) return;
    setSigning(true);
    setError(null);
    try {
      const createdAt = getChainNow();
      const text = await signEntryQr(walletClient, address, ticketId, BigInt(createdAt));
      if (mounted.current) setQr({ text, createdAt });
    } catch (e) {
      if (mounted.current) setError(friendlyError(e));
    } finally {
      if (mounted.current) setSigning(false);
    }
  }, [walletClient, address, ticketId, getChainNow]);

  // Silent signers only (local test accounts): make a code now and refresh it every 30 seconds.
  useEffect(() => {
    if (!signsSilently) return;
    const first = setTimeout(makeCode, 0);
    const refresh = setInterval(makeCode, QR_REFRESH_SECONDS * 1000);
    return () => {
      clearTimeout(first);
      clearInterval(refresh);
    };
  }, [signsSilently, makeCode]);

  const secondsLeft = qr ? Math.max(0, qr.createdAt + QR_VALIDITY_SECONDS - now) : 0;
  const expired = qr !== null && secondsLeft === 0;

  async function copy() {
    if (!qr) return;
    try {
      await navigator.clipboard.writeText(qr.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: ignore
    }
  }

  // Browser wallet, no code yet: explain the signature and wait for a click.
  if (!qr && !signsSilently) {
    return (
      <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-line bg-bg p-5 text-center">
        <p className="max-w-sm text-sm text-muted">
          Your wallet will sign a message that proves you own this ticket. Signing is free: nothing is sent to the
          blockchain.
        </p>
        {error && <p className="text-sm text-bad">{error}</p>}
        <Button onClick={makeCode} disabled={signing}>
          {signing ? "Waiting for your wallet…" : "Sign and show my code"}
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-line bg-bg p-4">
      {error && <p className="text-sm text-bad">{error}</p>}
      {qr ? (
        <>
          {/* QR codes need dark-on-white to scan reliably, also in dark mode. */}
          <div className={`rounded-lg bg-white p-3 ${expired ? "opacity-20" : ""}`}>
            <QRCode value={qr.text} size={208} />
          </div>
          <p className="text-sm text-muted">
            {expired ? "This code expired." : `Valid for ${secondsLeft}s`}
            {signsSilently && !expired && " · refreshes automatically"}
          </p>
          <div className="flex gap-2">
            {(!signsSilently || expired) && (
              <Button variant="secondary" onClick={makeCode} disabled={signing}>
                {signing ? "Waiting for your wallet…" : "New code"}
              </Button>
            )}
            <Button variant="secondary" onClick={copy} title="For testing without a camera: paste this into the Gate page">
              {copied ? "Copied" : "Copy code"}
            </Button>
          </div>
        </>
      ) : (
        !error && <p className="text-sm text-muted">Signing your entry code…</p>
      )}
    </div>
  );
}
