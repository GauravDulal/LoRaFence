import { useEffect, useRef, useState, type ReactNode } from "react";
import { ZONE_STYLE } from "../lib/format";
import type { Zone } from "../types";

export function Spinner({ label = "Loading", fullscreen = false }: { label?: string; fullscreen?: boolean }) {
  const body = (
    <div role="status" className="flex items-center gap-3 text-sm text-slate-400">
      <span className="size-4 animate-spin rounded-full border-2 border-white/15 border-t-brand-400" aria-hidden />
      {label}
    </div>
  );
  return fullscreen ? <div className="grid h-full place-items-center">{body}</div> : body;
}

export function ZoneBadge({ zone, className = "" }: { zone: Zone; className?: string }) {
  const s = ZONE_STYLE[zone];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${s.badge} ${className}`}>
      <span className={`size-1.5 rounded-full ${s.dot}`} aria-hidden />
      {s.label}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-white">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="btn-ghost py-1" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-12 text-center">
      <p className="font-medium text-slate-200">{title}</p>
      {children && <div className="max-w-md text-sm text-slate-400">{children}</div>}
    </div>
  );
}

export function Dialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close?.();
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-white/10 bg-ink-900 p-0 text-slate-100 backdrop:bg-black/60"
    >
      <div className="flex items-center justify-between border-b border-white/8 px-5 py-3">
        <h2 className="font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:text-white" aria-label="Close">
          ✕
        </button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

/** Shows a one-time secret (gateway API key, collar key) with copy, and a clear "shown once" warning. */
export function SecretReveal({ label, value, hint }: { label: string; value: string; hint: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <p className="label">{label}</p>
      <div className="flex gap-2">
        <code className="block min-w-0 flex-1 overflow-x-auto rounded-lg border border-white/10 bg-ink-950 px-3 py-2 font-mono text-xs text-emerald-200">
          {value}
        </code>
        <button
          type="button"
          className="btn-ghost shrink-0"
          onClick={() => void navigator.clipboard?.writeText(value).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="text-xs text-amber-300">This is shown only once. {hint}</p>
    </div>
  );
}

export function StatusDot({ status }: { status: "connecting" | "live" | "offline" }) {
  const map = {
    live: ["bg-emerald-400", "Live"],
    connecting: ["bg-amber-400 animate-pulse", "Connecting"],
    offline: ["bg-rose-500", "Reconnecting"],
  } as const;
  const [cls, label] = map[status];
  return (
    <span className="inline-flex items-center gap-2 text-xs text-slate-400" aria-live="polite">
      <span className={`size-2 rounded-full ${cls}`} aria-hidden />
      {label}
    </span>
  );
}
