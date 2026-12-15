import type { ReactNode } from "react";
import { formatMs } from "../format";
import type { DeviceInfo } from "../device";
import { MemoryPreflightPanel } from "./MemoryPreflightPanel";
import type { Assessment, Offer } from "../types";

type StatusTone = "ok" | "warn" | "muted" | "bad";

export function DeviceAssessmentPanel(props: {
  device: DeviceInfo;
  benchmarkMs: number | null;
  connection: string;
  online: boolean;
  offer?: Offer | null;
  compact?: boolean;
}) {
  const { device, benchmarkMs, connection, online, offer, compact } = props;
  const assessment = offer?.assessment ?? null;
  const cpuValue = device.hardware_concurrency == null ? "Not available" : String(device.hardware_concurrency);
  const cpuStatus = cpuStatusFor(device, offer ?? null);
  const ram = ramCard(device);
  const gpu = gpuCard(device);
  const browser = browserCard(benchmarkMs, connection, online);

  return (
    <section className={compact ? "space-y-3" : "space-y-4"} data-testid="device-assessment">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">Device Assessment</h3>
          <p className="mt-0.5 text-xs text-muted">
            {device.browser || "Browser"} · {device.device_type}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${toneClass(overallTone(offer ?? null, assessment))}`}>
          {overallLabel(offer ?? null, assessment)}
        </span>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        <ResourceCard
          icon={<CpuIcon />}
          title="CPU"
          value={cpuValue}
          unit={device.hardware_concurrency == null ? undefined : "logical processors"}
          badge={cpuStatus.label}
          tone={cpuStatus.tone}
          detail={
            benchmarkMs == null
              ? "Browser-reported cores · benchmark not measured yet"
              : `Benchmark ${formatMs(benchmarkMs)} · browser-reported cores`
          }
        />
        <ResourceCard
          icon={<RamIcon />}
          title="Memory"
          value={ram.value}
          unit={ram.unit}
          badge={ram.badge}
          tone={ram.tone}
          detail={ram.detail}
        />
        <ResourceCard
          icon={<GpuIcon />}
          title="GPU"
          value={gpu.value}
          badge={gpu.badge}
          tone={gpu.tone}
          detail={gpu.detail}
        />
        <ResourceCard
          icon={<BrowserIcon />}
          title="Browser"
          value={browser.value}
          unit={browser.unit}
          badge={browser.badge}
          tone={browser.tone}
          detail={browser.detail}
        />
      </div>

      {offer ? <MemoryPreflightPanel device={device} offer={offer} compact={compact} title="Task memory preflight" /> : null}

      <AiAssessmentBlock offer={offer ?? null} assessment={assessment} />
    </section>
  );
}

function AiAssessmentBlock({ offer, assessment }: { offer: Offer | null; assessment: Assessment | null }) {
  if (!offer && !assessment) {
    return (
      <div className="rounded-xl border border-line bg-elevated/40 px-3 py-3">
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted">AI Device Assessment</p>
        <p className="mt-1 text-sm text-muted">Not available until a job is selected.</p>
      </div>
    );
  }

  const suitability = suitabilityLabel(offer, assessment);
  const categories = offer?.category_label || offer?.kind || "—";
  const source = assessment?.source || (offer ? "eligibility rules" : "unavailable");
  const line = assessment?.summary || offer?.eligibility || "No assessment yet.";
  const support = assessment?.resource_note || offer?.requirements_note || "";

  return (
    <div className="rounded-xl border border-line bg-elevated/40 px-3 py-3" data-testid="ai-device-assessment">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted">AI Device Assessment</p>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${toneClass(suitability.tone)}`}>
          {suitability.label}
        </span>
      </div>
      <p className="mt-2 text-sm">
        <span className="text-muted">Recommended · </span>
        {categories}
        {assessment?.recommended_task_size ? ` · ${assessment.recommended_task_size}` : ""}
      </p>
      <p className="mt-1 text-sm text-muted">{line}</p>
      {support ? <p className="mt-1 text-xs text-muted">{support}</p> : null}
      <p className="mt-2 text-[11px] text-muted">Source · {source}</p>
    </div>
  );
}

function ResourceCard(props: {
  icon: ReactNode;
  title: string;
  value: string;
  unit?: string;
  badge: string;
  tone: StatusTone;
  detail: string;
}) {
  return (
    <article className="rounded-2xl border border-line bg-card/90 p-3.5 sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-muted">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-line bg-elevated/50 text-accent">
            {props.icon}
          </span>
          <p className="text-xs font-medium uppercase tracking-[0.12em]">{props.title}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${toneClass(props.tone)}`}>
          {props.badge}
        </span>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight tabular-nums text-text sm:text-[1.65rem]">
        {props.value}
        {props.unit ? <span className="ml-1.5 text-xs font-medium text-muted">{props.unit}</span> : null}
      </p>
      <p className="mt-1.5 text-xs leading-5 text-muted">{props.detail}</p>
    </article>
  );
}

function cpuStatusFor(device: DeviceInfo, offer: Offer | null): { label: string; tone: StatusTone } {
  if (device.hardware_concurrency == null) return { label: "Not available", tone: "muted" };
  if (!offer) return { label: "Reported", tone: "ok" };
  if (offer.eligible) return { label: "Suitable", tone: "ok" };
  if (device.hardware_concurrency < offer.min_cores) return { label: "Below requirement", tone: "warn" };
  return { label: "Limited", tone: "warn" };
}

function ramCard(device: DeviceInfo): { value: string; unit?: string; badge: string; tone: StatusTone; detail: string } {
  if (device.device_memory_gb != null) {
    const heap =
      device.js_heap_mb != null
        ? ` · heap ${device.js_heap_mb} MB used${device.js_heap_limit_mb != null ? ` / ${device.js_heap_limit_mb} MB limit` : ""}`
        : "";
    return {
      value: String(device.device_memory_gb),
      unit: "GB approx.",
      badge: "Approximate",
      tone: "ok",
      detail: `navigator.deviceMemory · not free system RAM${heap}`,
    };
  }
  if (device.js_heap_mb != null) {
    return {
      value: String(device.js_heap_mb),
      unit: "MB heap used",
      badge: "Heap only",
      tone: "warn",
      detail:
        device.js_heap_limit_mb != null
          ? `performance.memory · limit ${device.js_heap_limit_mb} MB · device RAM not exposed`
          : "performance.memory · device RAM not exposed by this browser",
    };
  }
  return {
    value: "Not exposed",
    badge: "Browser limit",
    tone: "muted",
    detail: "Not exposed by this browser (no deviceMemory or performance.memory)",
  };
}

function gpuCard(device: DeviceInfo): { value: string; badge: string; tone: StatusTone; detail: string } {
  if (device.gpu_available) {
    return {
      value: "WebGPU",
      badge: "Available",
      tone: "ok",
      detail: device.gpu_adapter ? `Adapter · ${device.gpu_adapter}` : "Adapter detected · no utilization metric",
    };
  }
  if ("gpu" in navigator) {
    return {
      value: "WebGPU",
      badge: "No adapter",
      tone: "warn",
      detail: "API present · adapter not available",
    };
  }
  return {
    value: "Unavailable",
    badge: "Unsupported",
    tone: "muted",
    detail: "WebGPU not available in this browser",
  };
}

function browserCard(
  benchmarkMs: number | null,
  connection: string,
  online: boolean,
): { value: string; unit?: string; badge: string; tone: StatusTone; detail: string } {
  if (benchmarkMs != null) {
    return {
      value: formatMs(benchmarkMs),
      badge: "Measured",
      tone: "ok",
      detail: `Hash-chain sample · ${online ? "online" : "offline"} · ${connection}`,
    };
  }
  return {
    value: "Not measured",
    badge: "Pending",
    tone: "muted",
    detail: `Benchmark runs after join · ${online ? "online" : "offline"} · ${connection}`,
  };
}

function suitabilityLabel(offer: Offer | null, assessment: Assessment | null): { label: string; tone: StatusTone } {
  if (offer && !offer.eligible) return { label: "Unsupported", tone: "bad" };
  if (assessment) {
    if (assessment.suitable) return { label: "Suitable", tone: "ok" };
    return { label: "Limited", tone: "warn" };
  }
  if (offer?.eligible) return { label: "Suitable", tone: "ok" };
  return { label: "Not available", tone: "muted" };
}

function overallTone(offer: Offer | null, assessment: Assessment | null): StatusTone {
  return suitabilityLabel(offer, assessment).tone;
}

function overallLabel(offer: Offer | null, assessment: Assessment | null): string {
  if (!offer) return "Device profile";
  return suitabilityLabel(offer, assessment).label;
}

function toneClass(tone: StatusTone): string {
  switch (tone) {
    case "ok":
      return "bg-accent/15 text-accent";
    case "warn":
      return "bg-warn/15 text-warn";
    case "bad":
      return "bg-bad/15 text-bad";
    case "muted":
      return "bg-white/10 text-muted";
    default: {
      const unexpected: never = tone;
      return unexpected;
    }
  }
}

function CpuIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <rect x="7" y="7" width="10" height="10" rx="1.5" />
      <path d="M9 1v3M12 1v3M15 1v3M9 20v3M12 20v3M15 20v3M1 9h3M1 12h3M1 15h3M20 9h3M20 12h3M20 15h3" />
    </svg>
  );
}

function RamIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <rect x="3" y="7" width="18" height="10" rx="2" />
      <path d="M7 7v10M11 7v10M15 7v10M7 17v3M17 17v3" />
    </svg>
  );
}

function GpuIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <circle cx="9" cy="12" r="2.5" />
      <path d="M14 10h5M14 14h3" />
    </svg>
  );
}

function BrowserIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </svg>
  );
}
