import type { ButtonHTMLAttributes, ReactNode } from "react";
import { statusLabel } from "./status";

const tones: Record<string, string> = {
  active: "bg-accent/15 text-accent",
  online: "bg-accent/15 text-accent",
  completed: "bg-accent/15 text-accent",
  COMPLETED: "bg-accent/15 text-accent",
  approved: "bg-accent/15 text-accent",
  created: "bg-cyan/15 text-cyan",
  queued: "bg-cyan/15 text-cyan",
  ASSIGNED: "bg-cyan/15 text-cyan",
  awaiting_owner_review: "bg-warn/15 text-warn",
  running: "bg-cyan/20 text-cyan",
  RUNNING: "bg-cyan/20 text-cyan",
  paused: "bg-warn/15 text-warn",
  REQUEUED: "bg-warn/15 text-warn",
  revision_requested: "bg-warn/15 text-warn",
  needs_attention: "bg-bad/15 text-bad",
  FAILED: "bg-bad/15 text-bad",
  rejected: "bg-bad/15 text-bad",
  PENDING: "bg-white/5 text-muted",
  offline: "bg-bad/10 text-bad",
  stopped: "bg-white/10 text-muted",
  left: "bg-white/10 text-muted",
  draft: "bg-white/10 text-muted",
  cancelled: "bg-white/10 text-muted",
  paused_job: "bg-warn/15 text-warn",
};

export type IconName =
  | "overview"
  | "fleet"
  | "jobs"
  | "tasks"
  | "scheduler"
  | "recovery"
  | "analytics"
  | "settings";

export function Icon({ name, className = "h-4 w-4" }: { name: IconName; className?: string }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (name) {
    case "overview":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
          <rect x="3" y="3" width="7" height="7" rx="1.5" {...common} />
          <rect x="14" y="3" width="7" height="7" rx="1.5" {...common} />
          <rect x="3" y="14" width="7" height="7" rx="1.5" {...common} />
          <rect x="14" y="14" width="7" height="7" rx="1.5" {...common} />
        </svg>
      );
    case "fleet":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
          <rect x="3" y="4" width="7" height="5" rx="1" {...common} />
          <rect x="14" y="4" width="7" height="5" rx="1" {...common} />
          <path d="M6.5 9v3.5h11V9M12 12.5V17" {...common} />
          <rect x="8" y="17" width="8" height="3" rx="1" {...common} />
        </svg>
      );
    case "jobs":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
          <rect x="4" y="4" width="16" height="16" rx="2" {...common} />
          <path d="M8 9h8M8 12h8M8 15h5" {...common} />
        </svg>
      );
    case "tasks":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
          <path d="M4 7h16M4 12h16M4 17h10" {...common} />
          <circle cx="18" cy="17" r="2" {...common} />
        </svg>
      );
    case "scheduler":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
          <path d="M12 3v3M12 18v3M4.9 6.5l2.1 2.1M17 15.4l2.1 2.1M3 12h3M18 12h3M4.9 17.5l2.1-2.1M17 8.6l2.1-2.1" {...common} />
          <circle cx="12" cy="12" r="3" {...common} />
        </svg>
      );
    case "recovery":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
          <path d="M4 12a8 8 0 1 0 2.3-5.6" {...common} />
          <path d="M4 4v5h5" {...common} />
        </svg>
      );
    case "analytics":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
          <path d="M4 19V5M4 19h16" {...common} />
          <path d="M8 15v-4M12 15V8M16 15v-6" {...common} />
        </svg>
      );
    case "settings":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
          <circle cx="12" cy="12" r="3" {...common} />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" {...common} />
        </svg>
      );
    default: {
      const unexpected: never = name;
      return unexpected;
    }
  }
}

/** User-facing product name. Internal keys and repo names stay ComputeLink / swarm-ai-*. */
export const BRAND_NAME = "SWARM AI";

export function Mark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <linearGradient id="swarm-mark" x1="4" y1="4" x2="28" y2="28">
          <stop stopColor="#42CDB0" />
          <stop offset="1" stopColor="#239E91" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#swarm-mark)" />
      <circle cx="16" cy="16" r="2.4" fill="#071426" />
      <circle cx="8" cy="11" r="1.7" fill="#071426" />
      <circle cx="24" cy="11" r="1.7" fill="#071426" />
      <circle cx="9" cy="22" r="1.7" fill="#071426" />
      <circle cx="23" cy="22" r="1.7" fill="#071426" />
      <path
        d="M14.2 15.2 9.4 12.2M17.8 15.2 22.6 12.2M14.4 17.4 10.4 20.8M17.6 17.4 21.6 20.8"
        stroke="#071426"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrandMark({
  className = "",
  markClassName = "h-8 w-8 shrink-0",
  titleClassName = "text-sm font-semibold tracking-tight",
  subtitle,
}: {
  className?: string;
  markClassName?: string;
  titleClassName?: string;
  subtitle?: string;
}) {
  return (
    <div className={`flex min-w-0 items-center gap-3 ${className}`}>
      <Mark className={markClassName} />
      <div className="min-w-0">
        <p className={`truncate ${titleClassName}`}>
          <span className="tracking-[0.04em]">SWARM</span>
          <span className="ml-1.5 font-medium text-accent">AI</span>
        </p>
        {subtitle ? <p className="truncate text-xs text-muted">{subtitle}</p> : null}
      </div>
    </div>
  );
}

export function Pill({ value }: { value: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${tones[value] ?? "bg-white/5 text-muted"}`}>
      {statusLabel(value)}
    </span>
  );
}

const buttonTones = {
  primary:
    "bg-accent text-ink shadow-[0_0_28px_rgb(66_205_176/0.22)] hover:brightness-110 active:scale-[0.98]",
  ghost: "border border-line bg-elevated/50 text-text hover:border-accent/40 hover:bg-elevated active:scale-[0.98]",
  bad: "bg-bad text-ink hover:brightness-110 active:scale-[0.98]",
  warn: "bg-warn text-ink hover:brightness-110 active:scale-[0.98]",
};

export function Button({
  tone = "primary",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof buttonTones }) {
  return (
    <button
      type={type}
      className={`rounded-xl px-3.5 py-2 text-sm font-semibold transition duration-150 disabled:pointer-events-none disabled:opacity-40 ${buttonTones[tone]} ${className}`}
      {...props}
    />
  );
}

export const inputClass =
  "w-full rounded-xl border border-line bg-ink/70 px-3 py-2 text-sm text-text outline-none transition placeholder:text-muted/70 focus:border-accent/70 focus:bg-ink/90";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="text-muted">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Card({ title, action, children, className = "" }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card-lift surface-card rounded-2xl p-4 ${className}`}>
      {title ? (
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold tracking-wide text-text">{title}</h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton-shine rounded-xl ${className}`} />;
}

export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-card/30 px-4 py-10 text-center">
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-elevated/60 text-accent">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <path d="M8 12h8M12 8v8" />
        </svg>
      </div>
      <p className="font-medium">{title}</p>
      <p className="mx-auto mt-1 max-w-xl text-sm leading-6 text-muted">{body}</p>
    </div>
  );
}

export function Metric({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="card-lift surface-card rounded-2xl px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-text">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Table({ headers, children }: { headers: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-muted">
            {headers.map((header) => (
              <th key={header} className="pb-2 pr-4 font-medium whitespace-nowrap">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <tr className="border-t border-line align-top">{children}</tr>;
}

export function Cell({ children, mono = false }: { children: ReactNode; mono?: boolean }) {
  return <td className={`py-2.5 pr-4 whitespace-nowrap ${mono ? "font-mono text-xs" : ""}`}>{children}</td>;
}
