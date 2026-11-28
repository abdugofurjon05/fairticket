"use client";
// A small status message at the bottom of the screen ("Buying ticket…", "Done ✓", errors).
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

type Kind = "pending" | "success" | "error";
type Toast = { id: number; kind: Kind; text: string };

const ToastContext = createContext<{ show: (kind: Kind, text: string) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);

  const show = useCallback((kind: Kind, text: string) => setToast({ id: Date.now(), kind, text }), []);

  // Success and error messages disappear after a few seconds; "pending" stays until replaced.
  useEffect(() => {
    if (!toast || toast.kind === "pending") return;
    const timer = setTimeout(() => setToast((t) => (t?.id === toast.id ? null : t)), toast.kind === "error" ? 7000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const value = useMemo(() => ({ show }), [show]);
  const tone =
    toast?.kind === "error" ? "border-bad text-bad" : toast?.kind === "success" ? "border-ok text-ok" : "border-line text-fg";

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
        {toast && (
          <div className={`pointer-events-auto max-w-md rounded-lg border bg-card px-4 py-3 text-sm shadow-lg ${tone}`}>
            {toast.kind === "pending" && <span className="mr-2 inline-block size-2 animate-pulse rounded-full bg-accent" />}
            {toast.text}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
