import { useState, type FormEvent } from "react";
import { api } from "../api";
import { FractalImage } from "../fractal";
import { ago, shortId } from "../format";
import { Button, Card, Empty, Field, Pill, inputClass } from "../ui";
import type { PanelProps } from "./props";

type Kind = "mandelbrot" | "hash_chain";
type Quality = "draft" | "standard" | "fine";

const qualityIters: Record<Quality, number> = { draft: 40, standard: 80, fine: 160 };

export function Jobs({ data, now, masterToken, reload, reportError }: PanelProps) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("mandelbrot");
  const [name, setName] = useState("Mandelbrot set");
  const [width, setWidth] = useState(320);
  const [height, setHeight] = useState(240);
  const [quality, setQuality] = useState<Quality>("standard");
  const [maxIter, setMaxIter] = useState(80);
  const [tiles, setTiles] = useState(12);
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
          tiles,
          quality,
        });
      } else {
        await api.createJob(data.session.id, masterToken, {
          name,
          kind,
          total_units: total,
          chunk_size: chunk,
        });
      }
      setOpen(false);
      await reload();
    } catch (error) {
      reportError(error instanceof Error ? error.message : "Could not create the job.");
    } finally {
      setPending(false);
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
                  const next = event.target.value === "hash_chain" ? "hash_chain" : "mandelbrot";
                  setKind(next);
                  setName(next === "mandelbrot" ? "Mandelbrot set" : "Range scan");
                }}
              >
                <option value="mandelbrot">Mandelbrot rendering</option>
                <option value="hash_chain">Hash chain</option>
              </select>
            </Field>
            <Field label="Name">
              <input className={inputClass} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} required />
            </Field>
            {kind === "mandelbrot" ? (
              <>
                <Field label="Image width">
                  <input className={inputClass} type="number" min={48} max={360} value={width} onChange={(event) => setWidth(Number(event.target.value))} required />
                </Field>
                <Field label="Image height">
                  <input className={inputClass} type="number" min={48} max={360} value={height} onChange={(event) => setHeight(Number(event.target.value))} required />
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
                <Field label="Tile count" hint={`At most ${data.settings.max_tasks_per_job} tasks. The grid may round to a nearby count.`}>
                  <input className={inputClass} type="number" min={1} max={200} value={tiles} onChange={(event) => setTiles(Number(event.target.value))} required />
                </Field>
              </>
            ) : (
              <>
                <Field label="Total steps">
                  <input className={inputClass} type="number" min={1} value={total} onChange={(event) => setTotal(Number(event.target.value))} required />
                </Field>
                <Field label="Steps per task" hint={chunk > 0 ? `${Math.ceil(total / chunk)} tasks` : ""}>
                  <input className={inputClass} type="number" min={1} value={chunk} onChange={(event) => setChunk(Number(event.target.value))} required />
                </Field>
              </>
            )}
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
        <Empty title="No jobs yet." body="Start a Mandelbrot render or a hash-chain range. Connected workers that are not paused will claim the tasks." />
      ) : (
        data.jobs.map((job) => {
          const pct = job.task_count === 0 ? 0 : Math.round((job.completed_tasks / job.task_count) * 100);
          const image = job.assembled?.kind === "mandelbrot" ? job.assembled : null;
          return (
            <Card key={job.id} title={job.name} action={<Pill value={job.status} />}>
              <p className="text-sm text-muted">
                {job.kind === "mandelbrot" ? "Mandelbrot" : "Hash chain"} · {shortId(job.id)} · {job.completed_tasks}/{job.task_count} tasks · created {ago(job.created_at, now)}
              </p>
              {job.params ? (
                <p className="mt-1 text-xs text-muted">
                  {job.params.width}×{job.params.height} · {job.params.max_iter} iterations · {job.params.quality} · {job.params.cols * job.params.rows} tiles
                </p>
              ) : null}
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink">
                <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
              </div>
              {job.failed_tasks > 0 ? <p className="mt-2 text-sm text-warn">{job.failed_tasks} failed. Requeue them from Failure Recovery.</p> : null}
              {image ? (
                <div className="mt-4">
                  <FractalImage image={image.image} width={image.width} height={image.height} maxIter={image.max_iter} />
                </div>
              ) : null}
              {job.assembled?.kind === "hash_chain" ? (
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
