import type { DeviceInfo } from "../device";
import {
  buildMemoryPreflight,
  compatibilityLabel,
  formatMb,
  type MemoryCompatibility,
  type MemoryPreflight,
} from "../memoryPreflight";
import type { Offer } from "../types";

export function MemoryPreflightPanel(props: {
  device: DeviceInfo;
  offer?: Offer | null;
  compact?: boolean;
  title?: string;
}) {
  const preflight = buildMemoryPreflight(props.device, props.offer ?? null);
  return <MemoryPreflightView preflight={preflight} compact={props.compact} title={props.title} />;
}

export function MemoryPreflightView(props: {
  preflight: MemoryPreflight;
  compact?: boolean;
  title?: string;
}) {
  const { preflight: p } = props;
  const deviceRam =
    p.deviceMemoryGb != null ? `${p.deviceMemoryGb} GB (approx.)` : "Not exposed by this browser";
  const heapUsed = p.jsHeapUsedMb != null ? formatMb(p.jsHeapUsedMb) : "Not exposed by this browser";
  const heapLimit = p.jsHeapLimitMb != null ? formatMb(p.jsHeapLimitMb) : "Not exposed by this browser";
  const taskMem =
    p.task.estimatedMb != null
      ? `${formatMb(p.task.estimatedMb)} · ${confidenceLabel(p.task.confidence)}`
      : `Unknown · ${p.task.detail}`;
  const budget =
    p.budget.estimatedMb != null ? formatMb(p.budget.estimatedMb) : "Not exposed by this browser";
  const barPct =
    p.task.estimatedMb != null && p.budget.estimatedMb != null && p.budget.estimatedMb > 0
      ? Math.min(100, Math.round((p.task.estimatedMb / p.budget.estimatedMb) * 100))
      : null;

  return (
    <section
      className={`rounded-2xl border border-line bg-elevated/40 ${props.compact ? "p-3 space-y-2" : "p-4 space-y-3"}`}
      data-testid="memory-preflight"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight">{props.title ?? "Memory preflight"}</h3>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${compatTone(p.compatibility)}`}
          data-testid="memory-compatibility"
        >
          {compatibilityLabel(p.compatibility)}
        </span>
      </div>

      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <Row label="Device RAM" value={deviceRam} />
        <Row label="Browser heap used" value={heapUsed} />
        <Row label="Browser heap limit" value={heapLimit} />
        <Row label="Estimated task memory" value={taskMem} testId="task-memory-estimate" />
        <Row label="Estimated task budget" value={budget} testId="task-memory-budget" />
        <Row label="Measurement source" value={sourceLabel(p.memorySource)} />
      </dl>

      {barPct != null ? (
        <div>
          <div className="mb-1 flex justify-between text-[11px] text-muted">
            <span>Task estimate vs budget</span>
            <span className="tabular-nums">{barPct}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-ink" role="progressbar" aria-valuenow={barPct} aria-valuemin={0} aria-valuemax={100}>
            <div
              className={`h-full rounded-full transition-[width] duration-500 ${
                p.compatibility === "insufficient"
                  ? "bg-bad"
                  : p.compatibility === "caution"
                    ? "bg-warn"
                    : "bg-cyan"
              }`}
              style={{ width: `${barPct}%` }}
            />
          </div>
        </div>
      ) : null}

      <p className="text-[11px] text-muted">{p.budget.method}</p>
      <p className="text-[11px] text-muted">{p.task.detail}</p>
      {p.warning ? (
        <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn" role="status" data-testid="memory-warning">
          {p.warning}
        </p>
      ) : null}
      <p className="text-[10px] text-muted">
        Browser memory APIs are hints only. Exact free system RAM is not available to JavaScript. The Java coordinator remains authoritative for assignment.
      </p>
    </section>
  );
}

function Row({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-sm" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

function confidenceLabel(value: "job_requirement" | "workload_estimate" | "unknown"): string {
  switch (value) {
    case "job_requirement":
      return "job requirement";
    case "workload_estimate":
      return "workload estimate";
    case "unknown":
      return "unknown";
    default: {
      const unexpected: never = value;
      return unexpected;
    }
  }
}

function sourceLabel(source: DeviceInfo["memory_source"]): string {
  switch (source) {
    case "deviceMemory":
      return "navigator.deviceMemory";
    case "performance.memory":
      return "performance.memory";
    case "deviceMemory+performance.memory":
      return "deviceMemory + performance.memory";
    case "unavailable":
      return "Not exposed by this browser";
    default: {
      const unexpected: never = source;
      return unexpected;
    }
  }
}

function compatTone(value: MemoryCompatibility): string {
  switch (value) {
    case "suitable":
      return "bg-cyan/15 text-cyan";
    case "caution":
      return "bg-warn/15 text-warn";
    case "insufficient":
      return "bg-bad/15 text-bad";
    case "unknown":
      return "bg-white/10 text-muted";
    default: {
      const unexpected: never = value;
      return unexpected;
    }
  }
}
