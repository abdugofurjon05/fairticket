// Small reusable pieces of UI.
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export function PageTitle({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-line bg-card p-4 sm:p-5 ${className}`}>{children}</div>;
}

type ButtonVariant = "primary" | "secondary" | "danger";
const buttonStyles: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-fg hover:opacity-90",
  secondary: "border border-line bg-card text-fg hover:bg-bg",
  danger: "border border-bad text-bad hover:bg-bad hover:text-white",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      className={`inline-flex items-center justify-center rounded-lg px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${buttonStyles[variant]} ${className}`}
      {...props}
    />
  );
}

type Tone = "ok" | "bad" | "warn" | "muted" | "accent";
const badgeStyles: Record<Tone, string> = {
  ok: "text-ok border-ok/40",
  bad: "text-bad border-bad/40",
  warn: "text-warn border-warn/40",
  muted: "text-muted border-line",
  accent: "text-accent border-accent/40",
};

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${badgeStyles[tone]}`}>
      {children}
    </span>
  );
}

export function Input({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: ReactNode }) {
  return (
    <label className="block text-sm">
      {label && <span className="mb-1 block font-medium">{label}</span>}
      <input
        className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-fg outline-none focus:border-accent"
        {...props}
      />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Notice({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "warn" | "bad" }) {
  const border = tone === "bad" ? "border-bad/50" : tone === "warn" ? "border-warn/50" : "border-line";
  return <div className={`rounded-xl border border-dashed ${border} bg-card p-4 text-sm text-muted`}>{children}</div>;
}

export function Loading() {
  return <p className="text-sm text-muted">Loading from the blockchain…</p>;
}
