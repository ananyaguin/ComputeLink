import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { backendOrigin } from "../origin";
import { shortId } from "../format";
import { Button, Card, Field, inputClass } from "../ui";
import type { Settings } from "../types";
import type { PanelProps } from "./props";

const fields: { key: keyof Settings; label: string; hint: string; step?: string }[] = [
  { key: "heartbeat_interval_s", label: "Heartbeat interval (seconds)", hint: "How often a worker checks in.", step: "0.5" },
  { key: "heartbeat_timeout_s", label: "Heartbeat timeout (seconds)", hint: "Must cover at least 3 intervals. One miss stays online.", step: "0.5" },
  { key: "lease_s", label: "Task lease (seconds)", hint: "Unfinished attempts are requeued after this, unless progress extends them.", step: "1" },
  { key: "join_token_ttl_hours", label: "New join links last (hours)", hint: "Existing links keep their current expiry until you issue a new one." },
  { key: "max_chunk", label: "Max steps per hash-chain task", hint: "Caps how much the master has to recompute." },
  { key: "max_tasks_per_job", label: "Max tasks per job", hint: "Stops one job from creating an unbounded queue." },
  { key: "benchmark_iters", label: "Benchmark steps", hint: "A fixed hash chain run once after join. Not a CPU percentage." },
  { key: "max_inflight", label: "Concurrent tasks per worker", hint: "How many leases one browser may hold at once. 1 to 4." },
];

export function SettingsPanel({ data, masterToken, socketState, reload, reportError, onForget }: PanelProps) {
  const [draft, setDraft] = useState<Settings>(data.settings);
  const [pending, setPending] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [health, setHealth] = useState("Checking…");
  const serialized = JSON.stringify(data.settings);

  useEffect(() => {
    setDraft(JSON.parse(serialized) as Settings);
  }, [serialized]);

  useEffect(() => {
    let alive = true;
    api
      .health()
      .then(() => {
        if (alive) setHealth("Reachable");
      })
      .catch(() => {
        if (alive) setHealth("Unreachable");
      });
    return () => {
      alive = false;
    };
  }, [data.session.id]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      await api.saveSettings(data.session.id, masterToken, draft);
      await reload();
    } catch (error) {
      reportError(error instanceof Error ? error.message : "Could not save settings.");
    } finally {
      setPending(false);
    }
  }

  const socket =
    socketState === "open" ? "Live" : socketState === "connecting" ? "Connecting" : socketState === "closed" ? "Reconnecting" : "Rejected";

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
      <form className="space-y-3 rounded-2xl border border-line bg-card p-4" onSubmit={(event) => void save(event)}>
        <h2 className="text-sm font-semibold">Heartbeat and leases</h2>
        {fields.map((field) => (
          <Field key={field.key} label={field.label} hint={field.hint}>
            <input
              className={inputClass}
              type="number"
              step={field.step ?? "1"}
              value={draft[field.key] ?? 0}
              onChange={(event) => setDraft({ ...draft, [field.key]: Number(event.target.value) })}
              required
            />
          </Field>
        ))}
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save settings"}
        </Button>
      </form>
      <div className="space-y-4">
        <Card title="Session">
          <p className="text-sm">{data.session.name}</p>
          <p className="mt-1 font-mono text-xs text-muted">{data.session.id}</p>
          <p className="mt-2 text-xs text-muted">Short id {shortId(data.session.id)}</p>
        </Card>
        <Card title="System health">
          <dl className="space-y-2 text-sm">
            <Row label="Coordinator" value={`${health} · ${backendOrigin()}`} />
            <Row label="WebSocket" value={socket} />
            <Row label="LAN address" value={data.config.lan_ip} />
            <Row label="This page port" value={window.location.port || "80"} />
            <Row label="Backend port" value={String(data.config.backend_port)} />
            <Row label="Theme" value="Electric blue on #0B1220" />
          </dl>
          <p className="mt-3 text-xs leading-5 text-muted">{data.config.note}</p>
        </Card>
        <Card title="Master token">
          <p className="text-sm text-muted">Stored in this browser only. Worker pages never see it.</p>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={showToken} onChange={(event) => setShowToken(event.target.checked)} />
            Show token
          </label>
          {showToken ? (
            <input className={`${inputClass} mt-2 font-mono text-xs`} readOnly value={masterToken} onFocus={(event) => event.target.select()} />
          ) : null}
          <Button tone="ghost" className="mt-3" onClick={onForget}>
            Forget token in this browser
          </Button>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-mono text-xs">{value}</dd>
    </div>
  );
}
