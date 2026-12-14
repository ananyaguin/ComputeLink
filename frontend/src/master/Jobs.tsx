import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { FractalCanvas } from "../fractal";
import { ago, formatMs, shortId } from "../format";
import { runLocalBaseline } from "../runTask";
import { Button, Card, Empty, Field, Pill, inputClass } from "../ui";
import type { ImageTile } from "../types";
import type { PanelProps } from "./props";

type Kind = "mandelbrot" | "hash_chain" | "sum_squares";
type Quality = "draft" | "standard" | "fine";

const qualityIters: Record<Quality, number> = { draft: 40, standard: 80, fine: 160 };

function kindLabel(kind: string): string {
  switch (kind) {
    case "mandelbrot":
      return "Mandelbrot";
    case "hash_chain":
      return "Hash chain";
    case "sum_squares":
      return "Sum of squares";
    default:
      return kind;
  }
}

export function Jobs({ data, now, masterToken, reload, reportError }: PanelProps) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("mandelbrot");
  const [name, setName] = useState("Mandelbrot set");
  const [width, setWidth] = useState(480);
  const [height, setHeight] = useState(360);
  const [quality, setQuality] = useState<Quality>("standard");
  const [maxIter, setMaxIter] = useState(80);
  const [zoom, setZoom] = useState(1);
  const [tiles, setTiles] = useState(12);
  const [pixels, setPixels] = useState<Record<string, ImageTile[]>>({});
  const [baseline, setBaseline] = useState<Record<string, number | "running">>({});
  const [total, setTotal] = useState(200_000);
  const [chunk, setChunk] = useState(100_000);
  const [pending, setPending] = useState(false);

  function pickQuality(next: Quality) {
    setQuality(next);
    setMaxIter(qualityIters[next]);
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      if (kind === "mandelbrot") {
        await api.createJob(data.session.id, masterToken, {
          name,
          kind,
          width,
          height,
          max_iter: maxIter,
          zoom,
          tiles,
          quality,
        });
      } else if (kind === "hash_chain" || kind === "sum_squares") {
        await api.createJob(data.session.id, masterToken, {
          name,
          kind,
          total_units: total,
          chunk_size: chunk,
        });
      } else {
        const unexpected: never = kind;
        throw new Error(unexpected);
      }
      setOpen(false);
      await reload();
    } catch (error) {
      reportError(error instanceof Error ? error.message : "Could not create the job.");
    } finally {
      setPending(false);
    }
  }

  const watch = data.jobs
    .filter((job) => job.kind === "mandelbrot" && job.completed_tasks > 0)
    .map((job) => `${job.id}:${job.completed_tasks}`)
    .join(",");

  useEffect(() => {
    const ids = watch
      .split(",")
      .filter(Boolean)
      .map((item) => item.split(":")[0]);
    if (ids.length === 0) return;
    let stop = false;
    for (const id of ids) {
      void api
        .jobTiles(id, masterToken)
        .then((rows) => {
          if (!stop) setPixels((prev) => ({ ...prev, [id]: rows }));
        })
        .catch(() => undefined);
    }
    return () => {
      stop = true;
    };
  }, [watch, masterToken]);

  async function measure(jobId: string) {
    const job = data.jobs.find((item) => item.id === jobId);
    if (!job?.params) return;
    setBaseline((prev) => ({ ...prev, [jobId]: "running" }));
    try {
      const elapsed = await runLocalBaseline(job.params);
      setBaseline((prev) => ({ ...prev, [jobId]: elapsed }));
    } catch (error) {
      setBaseline((prev) => {
        const next = { ...prev };
        delete next[jobId];
        return next;
      });
      reportError(error instanceof Error ? error.message : "The local baseline failed.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted">Workers claim tasks only after the session is active.</p>
        <Button onClick={() => setOpen(true)} disabled={data.session.status === "stopped"}>
          Create Job
        </Button>
      </div>
      {open ? (
        <Card title="New job">
          <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => void create(event)}>
            <Field label="Job type">
              <select
                className={inputClass}
                value={kind}
                onChange={(event) => {
                  const next = event.target.value;
                  const kindNext: Kind =
                    next === "hash_chain" ? "hash_chain" : next === "sum_squares" ? "sum_squares" : "mandelbrot";
                  setKind(kindNext);
                  setName(kindNext === "mandelbrot" ? "Mandelbrot set" : kindNext === "sum_squares" ? "Sum of squares" : "Range scan");
                }}
              >
                <option value="mandelbrot">Mandelbrot rendering</option>
                <option value="hash_chain">Hash chain</option>
                <option value="sum_squares">Sum of squares</option>
              </select>
            </Field>
            <Field label="Name">
              <input className={inputClass} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} required />
            </Field>
            {kind === "mandelbrot" ? (
              <>
                <Field label="Image width" hint="Up to 4096. A 4000×4000 image fits in 100 tiles.">
                  <input className={inputClass} type="number" min={48} max={4096} value={width} onChange={(event) => setWidth(Number(event.target.value))} required />
                </Field>
                <Field label="Image height">
                  <input className={inputClass} type="number" min={48} max={4096} value={height} onChange={(event) => setHeight(Number(event.target.value))} required />
                </Field>
                <Field label="Rendering quality" hint="Sets the iteration count. You can still edit it.">
                  <select className={inputClass} value={quality} onChange={(event) => pickQuality(event.target.value as Quality)}>
                    <option value="draft">Draft</option>
                    <option value="standard">Standard</option>
                    <option value="fine">Fine</option>
                  </select>
                </Field>
                <Field label="Maximum iterations">
                  <input className={inputClass} type="number" min={16} max={200} value={maxIter} onChange={(event) => setMaxIter(Number(event.target.value))} required />
                </Field>
                <Field label="Zoom level" hint="1 is the full view. Higher values crop toward the center.">
                  <input className={inputClass} type="number" min={1} max={16} value={zoom} onChange={(event) => setZoom(Number(event.target.value))} required />
                </Field>
                <Field label="Tile count" hint={`At most ${data.settings.max_tasks_per_job} tasks. Each tile must stay within 160,000 pixels.`}>
                  <input className={inputClass} type="number" min={1} max={500} value={tiles} onChange={(event) => setTiles(Number(event.target.value))} required />
                </Field>
              </>
            ) : kind === "hash_chain" || kind === "sum_squares" ? (
              <>
                <Field label="Total steps">
                  <input className={inputClass} type="number" min={1} value={total} onChange={(event) => setTotal(Number(event.target.value))} required />
                </Field>
                <Field label="Steps per task" hint={chunk > 0 ? `${Math.ceil(total / chunk)} tasks` : ""}>
                  <input className={inputClass} type="number" min={1} value={chunk} onChange={(event) => setChunk(Number(event.target.value))} required />
                </Field>
              </>
            ) : null}
            <div className="flex gap-2 md:col-span-2">
              <Button type="submit" disabled={pending}>
                {pending ? "Starting…" : "Start Job"}
              </Button>
              <Button tone="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {data.jobs.length === 0 ? (
        <Empty title="No jobs yet." body="Start a Mandelbrot render, a hash chain, or a sum of squares. Connected workers that are not paused will claim the tasks." />
      ) : (
        data.jobs.map((job) => {
          const pct = job.task_count === 0 ? 0 : Math.round((job.completed_tasks / job.task_count) * 100);
          const image = job.kind === "mandelbrot" && job.params ? job.params : null;
          const rows = pixels[job.id] ?? [];
          const local = baseline[job.id];
          const distributed = job.completed_at ? Date.parse(job.completed_at) - Date.parse(job.created_at) : null;
          const share = new Map<string, number>();
          for (const task of data.tasks) {
            if (task.job_id !== job.id || task.status !== "COMPLETED" || !task.assigned_worker_id) continue;
            share.set(task.assigned_worker_id, (share.get(task.assigned_worker_id) ?? 0) + 1);
          }
          const names = new Map(data.workers.map((worker) => [worker.id, worker.display_name]));
          return (
            <Card key={job.id} title={job.name} action={<Pill value={job.status} />}>
              <p className="text-sm text-muted">
                {kindLabel(job.kind)} · {shortId(job.id)} · {job.completed_tasks}/{job.task_count} tasks · created {ago(job.created_at, now)}
              </p>
              {job.kind === "hash_chain" || job.kind === "sum_squares" ? (
                <p className="mt-1 text-xs text-muted">
                  {job.total_units.toLocaleString()} steps · {job.chunk_size.toLocaleString()} per task · seed {job.seed}
                </p>
              ) : null}
              {job.params ? (
                <p className="mt-1 text-xs text-muted">
                  {job.params.width}×{job.params.height} · {job.params.max_iter} iterations · zoom {job.params.zoom ?? 1} · {job.params.quality} · {job.params.cols * job.params.rows} tiles
                </p>
              ) : null}
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink">
                <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
              </div>
              {share.size > 0 ? (
                <p className="mt-2 text-sm text-muted">
                  Worker contribution:{" "}
                  {[...share.entries()].map(([id, count]) => `${names.get(id) ?? shortId(id)} ${count}`).join(" · ")}
                </p>
              ) : null}
              {job.failed_tasks > 0 ? <p className="mt-2 text-sm text-warn">{job.failed_tasks} failed. Requeue them from Failure Recovery.</p> : null}
              {image ? (
                <div className="mt-4">
                  <p className="mb-2 text-sm text-muted">
                    {rows.length}/{job.task_count} tiles assembled from worker pixels.
                  </p>
                  <FractalCanvas width={image.width} height={image.height} maxIter={image.max_iter} tiles={rows} />
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Button tone="ghost" disabled={local === "running"} onClick={() => void measure(job.id)}>
                      {local === "running" ? "Measuring local baseline…" : "Measure local baseline"}
                    </Button>
                    {typeof local === "number" ? <p className="text-sm text-muted">This browser, same parameters: {formatMs(local)}.</p> : null}
                    {distributed != null ? <p className="text-sm text-muted">Distributed wall time: {formatMs(distributed)}.</p> : null}
                  </div>
                  {typeof local === "number" && distributed != null ? (
                    <p className="mt-2 text-xs text-muted">
                      Distributed time includes waiting and network transfer. It is not always shorter than one browser.
                    </p>
                  ) : null}
                </div>
              ) : null}
              {job.assembled?.kind === "hash_chain" || job.assembled?.kind === "sum_squares" ? (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm">Verified output ({job.assembled.chunks.length} chunks)</summary>
                  <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-ink p-3 font-mono text-xs">
                    {JSON.stringify(job.assembled.chunks, null, 2)}
                  </pre>
                </details>
              ) : null}
            </Card>
          );
        })
      )}
    </div>
  );
}
