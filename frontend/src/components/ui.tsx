import { useEffect, useRef, useState, type ReactNode } from "react";
import { ZONE_STYLE } from "../lib/format";
import type { Zone } from "../types";

/** The product mark: the two fence rings with a collar inside. Used in the console bar, the login and the landing page. */
export function Mark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} aria-hidden focusable="false">
      <rect x="2" y="5" width="28" height="22" rx="8" fill="none" stroke="currentColor" strokeWidth="2.2" opacity="0.55" />
      <rect x="8" y="10" width="16" height="12" rx="4.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="16" cy="16" r="2.6" fill="var(--color-orange)" />
    </svg>
  );
}

/** A grey dash for a missing value. */
export function Dash() {
  return (
    <span className="text-meta" aria-label="none">
      –
    </span>
  );
}

export function Spinner({ label = "Loading", fullscreen = false }: { label?: string; fullscreen?: boolean }) {
  const body = (
    <div role="status" className="flex items-center gap-3 text-sm text-soft">
      <span className="size-4 animate-spin rounded-full border-2 border-line border-t-soft" aria-hidden />
      {label}
    </div>
  );
  return fullscreen ? <div className="grid h-full min-h-48 place-items-center">{body}</div> : body;
}

export function ZoneBadge({ zone, className = "" }: { zone: Zone; className?: string }) {
  const s = ZONE_STYLE[zone];
  return (
    <span className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium whitespace-nowrap ${s.badge} ${className}`}>
      <span className={`size-1.5 rounded-full ${s.dot}`} aria-hidden />
      {s.label}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <header className="mb-6">
      {back && <div className="mb-2 text-sm text-soft">{back}</div>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="h-app">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-soft">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-4 rounded-lg bg-breach/12 px-4 py-3 text-sm text-fg">
      <span>
        <span className="font-medium text-breach">Error. </span>
        {message}
      </span>
      {onRetry && (
        <button type="button" className="btn-ghost btn-sm" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="panel flex flex-col items-center gap-2 px-6 py-12 text-center">
      <p className="font-medium text-fg">{title}</p>
      {children && <div className="max-w-md text-sm text-soft">{children}</div>}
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
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl bg-surface p-0 text-fg shadow-2xl shadow-black/60 backdrop:bg-black/65"
    >
      <div className="flex items-center justify-between px-5 pt-4 pb-2">
        <h2 className="h-panel">{title}</h2>
        <button type="button" onClick={onClose} className="grid size-8 place-items-center rounded-full text-soft hover:bg-raised hover:text-fg" aria-label="Close">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </button>
      </div>
      <div className="px-5 pt-2 pb-5">{children}</div>
    </dialog>
  );
}

/** Shows a one-time secret (gateway API key, collar key) with copy, and a clear "shown once" warning. */
export function SecretReveal({ label, value, hint }: { label: string; value: string; hint: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <p className="field-label">{label}</p>
      <div className="flex gap-2">
        <code className="block min-w-0 flex-1 overflow-x-auto rounded-lg bg-ground px-3 py-2 font-mono text-[13px] text-fg">{value}</code>
        <button type="button" className="btn-ghost shrink-0" onClick={() => void navigator.clipboard?.writeText(value).then(() => setCopied(true))}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="text-[13px] text-warn">This is shown only once. {hint}</p>
    </div>
  );
}

export function StatusDot({ status }: { status: "connecting" | "live" | "offline" }) {
  const map = {
    live: ["bg-safe", "Live"],
    connecting: ["bg-warn animate-pulse", "Connecting"],
    offline: ["bg-breach", "Reconnecting"],
  } as const;
  const [cls, label] = map[status];
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-soft" aria-live="polite">
      <span className={`size-2 rounded-full ${cls}`} aria-hidden />
      {label}
    </span>
  );
}
