import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { FractalCanvas, LuminanceCanvas } from "../fractal";
import { ago, formatMs, shortId } from "../format";
import { runLocalBaseline } from "../runTask";
import { Button, Card, Empty, Field, Pill, inputClass } from "../ui";
import type { ImageTile, ProjectInfo, WorkloadInfo } from "../types";
import type { PanelProps } from "./props";

type Kind =
  | "mandelbrot"
  | "hash_chain"
  | "sum_squares"
  | "monte_carlo_pi"
  | "record_review"
  | "render_3d"
  | "image_processing"
  | "video_processing";
type Quality = "draft" | "standard" | "fine";
type Scene = "default" | "twin";
type ImageOperation = "grayscale" | "blur" | "edge" | "brightness" | "contrast" | "sharpen";
type VideoOperation = "grayscale" | "resize_half" | "extract_frames";

const qualityIters: Record<Quality, number> = { draft: 40, standard: 80, fine: 160 };

function parseKind(value: string): Kind | null {
  switch (value) {
    case "mandelbrot":
    case "hash_chain":
    case "sum_squares":
    case "monte_carlo_pi":
    case "record_review":
    case "render_3d":
    case "image_processing":
    case "video_processing":
      return value;
    default:
      return null;
  }
}

function defaultName(kind: Kind): string {
  switch (kind) {
    case "mandelbrot":
      return "Mandelbrot set";
    case "hash_chain":
      return "Range scan";
    case "sum_squares":
      return "Sum of squares";
    case "monte_carlo_pi":
      return "Monte Carlo Pi";
    case "record_review":
      return "Record review";
    case "render_3d":
      return "3D render";
    case "image_processing":
      return "Image filter";
    case "video_processing":
      return "Video process";
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function statusLine(rows: { status: string; attempt_number: number }[]): string {
  const count = (status: string) => rows.filter((task) => task.status === status).length;
  const retried = rows.filter((task) => task.attempt_number > 1).length;
  return `Queued ${count("PENDING") + count("REQUEUED")} · Assigned ${count("ASSIGNED")} · Running ${count("RUNNING")} · Verified ${count("COMPLETED")} · Failed ${count("FAILED")} · Retried ${retried}`;
}

function kindLabel(kind: string): string {
  switch (kind) {
    case "mandelbrot":
      return "Mandelbrot";
    case "hash_chain":
      return "Hash chain";
    case "sum_squares":
      return "Sum of squares";
    case "monte_carlo_pi":
      return "Monte Carlo Pi";
    case "record_review":
      return "Record review (human)";
    case "render_3d":
      return "3D render";
    case "image_processing":
      return "Image processing";
    case "video_processing":
      return "Video processing";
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
  const [samples, setSamples] = useState(1);
  const [scene, setScene] = useState<Scene>("default");
  const [assetFile, setAssetFile] = useState<File | null>(null);
  const [imageOperation, setImageOperation] = useState<ImageOperation>("grayscale");
  const [videoOperation, setVideoOperation] = useState<VideoOperation>("grayscale");
  const [overlap, setOverlap] = useState(0);
  const [frameCount, setFrameCount] = useState(24);
  const [fps, setFps] = useState(2);
  const [framesPerTask, setFramesPerTask] = useState(4);
  const [pixels, setPixels] = useState<Record<string, ImageTile[]>>({});
  const [baseline, setBaseline] = useState<Record<string, number | "running">>({});
  const [total, setTotal] = useState(200_000);
  const [chunk, setChunk] = useState(100_000);
  const [pending, setPending] = useState(false);
  const [workloads, setWorkloads] = useState<WorkloadInfo[]>([]);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [projectId, setProjectId] = useState("");
  const [projectName, setProjectName] = useState("");
  const [summary, setSummary] = useState("");
  const [category, setCategory] = useState("mathematical");
  const [minCores, setMinCores] = useState(1);
  const [recordsText, setRecordsText] = useState("First record to review\nSecond record to review");

  useEffect(() => {
    let alive = true;
    void api.workloads().then((rows) => {
      if (alive) setWorkloads(rows);
    }).catch(() => undefined);
    void api.projects(data.session.id, masterToken).then((rows) => {
      if (!alive) return;
      setProjects(rows);
      setProjectId((current) => current || rows[0]?.id || "");
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [data.session.id, masterToken, data.jobs.length]);

  const selected = workloads.filter((item) => item.category === category);
  const executable = selected.filter((item) => item.executable);
  const blocked = selected.find((item) => !item.executable);

  async function addProject() {
    const created = await api.createProject(data.session.id, masterToken, projectName, "");
    setProjects((rows) => [...rows, created]);
    setProjectId(created.id);
    setProjectName("");
  }

  function pickQuality(next: Quality) {
    setQuality(next);
    setMaxIter(qualityIters[next]);
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const shared = {
        name,
        kind,
        project_id: projectId || null,
        summary,
        publish: false,
        min_cores: minCores,
      };
      switch (kind) {
        case "mandelbrot":
          await api.createJob(data.session.id, masterToken, {
            ...shared,
            width,
            height,
            max_iter: maxIter,
            zoom,
            tiles,
            quality,
          });
          break;
        case "hash_chain":
        case "sum_squares":
        case "monte_carlo_pi":
          await api.createJob(data.session.id, masterToken, {
            ...shared,
            total_units: total,
            chunk_size: chunk,
          });
          break;
        case "record_review": {
          const records = recordsText
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean);
          await api.createJob(data.session.id, masterToken, {
            ...shared,
            records,
          });
          break;
        }
        case "render_3d":
          await api.createJob(data.session.id, masterToken, {
            ...shared,
            width,
            height,
            tiles,
            samples,
            scene,
            quality,
          });
          break;
        case "image_processing": {
          if (!assetFile) throw new Error("Choose an image file to upload.");
          const uploaded = await api.uploadAsset(data.session.id, masterToken, assetFile, "image");
          await api.createJob(data.session.id, masterToken, {
            ...shared,
            asset_id: uploaded.id,
            operation: imageOperation,
            tiles,
            overlap,
          });
          break;
        }
        case "video_processing": {
          if (!assetFile) throw new Error("Choose a video file to upload.");
          const uploaded = await api.uploadAsset(data.session.id, masterToken, assetFile, "video");
          await api.createJob(data.session.id, masterToken, {
            ...shared,
            asset_id: uploaded.id,
            operation: videoOperation,
            frame_count: frameCount,
            fps,
            frames_per_task: framesPerTask,
            width,
            height,
          });
          break;
        }
        default: {
          const unexpected: never = kind;
          throw new Error(unexpected);
        }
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
    .filter(
      (job) =>
        (job.kind === "mandelbrot" || job.kind === "render_3d" || job.kind === "image_processing") &&
        job.completed_tasks > 0,
    )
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
      const params = job.params;
      const elapsed = await runLocalBaseline({
        width: params.width,
        height: params.height,
        max_iter: params.max_iter ?? 200,
        cols: params.cols ?? 1,
        rows: params.rows ?? 1,
        zoom: params.zoom,
      });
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
        <p className="text-sm text-muted">Save a job, then start it. Contributors claim tasks only after they accept that job and press Start contributing.</p>
        <Button onClick={() => setOpen(true)} disabled={data.session.status === "stopped"}>
          Add Job
        </Button>
      </div>
      {open ? (
        <Card title="Add job">
          <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => void create(event)}>
            <Field label="Project">
              <select className={inputClass} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                <option value="">No project yet</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>{project.name}</option>
                ))}
              </select>
            </Field>
            <Field label="New project name">
              <div className="flex gap-2">
                <input className={inputClass} value={projectName} maxLength={80} onChange={(event) => setProjectName(event.target.value)} />
                <Button type="button" tone="ghost" disabled={!projectName.trim()} onClick={() => void addProject().catch((error: unknown) => reportError(error instanceof Error ? error.message : "Could not create the project."))}>
                  Add
                </Button>
              </div>
            </Field>
            <Field label="Category">
              <select
                className={inputClass}
                value={category}
                onChange={(event) => {
                  const next = event.target.value;
                  setCategory(next);
                  const runnable = workloads.find((item) => item.category === next && item.executable);
                  const nextKind = runnable ? parseKind(runnable.id) : null;
                  if (nextKind) {
                    setKind(nextKind);
                    setName(defaultName(nextKind));
                    setAssetFile(null);
                  }
                }}
              >
                {[...new Map(workloads.map((item) => [item.category, item.category_label])).entries()].map(([id, label]) => (
                  <option key={id} value={id}>{label}</option>
                ))}
              </select>
            </Field>
            {blocked && executable.length === 0 ? (
              <div className="md:col-span-2 rounded-xl border border-line bg-ink/60 p-3 text-sm leading-6">
                <p>{blocked.unavailable_reason}</p>
                <p className="mt-2 text-muted">Planned settings: {blocked.fields.join(", ")}.</p>
              </div>
            ) : null}
            {executable.length > 0 ? (
            <Field label="Algorithm">
              <select
                className={inputClass}
                value={kind}
                onChange={(event) => {
                  const kindNext = parseKind(event.target.value);
                  if (!kindNext) return;
                  setKind(kindNext);
                  setName(defaultName(kindNext));
                  setAssetFile(null);
                }}
              >
                {executable.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </Field>
            ) : null}
            <Field label="What contributors should know">
              <input className={inputClass} value={summary} maxLength={500} onChange={(event) => setSummary(event.target.value)} />
            </Field>
            <details className="md:col-span-2">
              <summary className="cursor-pointer text-sm text-muted">Resource request</summary>
              <Field label="Logical processors requested" hint="Compared with the browser report. This is not measured CPU utilisation.">
                <input className={inputClass} type="number" min={1} max={256} value={minCores} onChange={(event) => setMinCores(Number(event.target.value))} />
              </Field>
            </details>
            {executable.length > 0 ? (
            <>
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
            ) : kind === "hash_chain" || kind === "sum_squares" || kind === "monte_carlo_pi" ? (
              <>
                <Field label={kind === "monte_carlo_pi" ? "Total samples" : "Total steps"}>
                  <input className={inputClass} type="number" min={1} value={total} onChange={(event) => setTotal(Number(event.target.value))} required />
                </Field>
                <Field label={kind === "monte_carlo_pi" ? "Samples per task" : "Steps per task"} hint={chunk > 0 ? `${Math.ceil(total / chunk)} tasks` : ""}>
                  <input className={inputClass} type="number" min={1} value={chunk} onChange={(event) => setChunk(Number(event.target.value))} required />
                </Field>
              </>
            ) : kind === "record_review" ? (
              <Field label="Records" hint="One record per line. Each line becomes a human-assisted task.">
                <textarea
                  className={inputClass}
                  rows={5}
                  value={recordsText}
                  onChange={(event) => setRecordsText(event.target.value)}
                  required
                />
              </Field>
            ) : kind === "render_3d" ? (
              <>
                <Field label="Image width">
                  <input className={inputClass} type="number" min={48} max={4096} value={width} onChange={(event) => setWidth(Number(event.target.value))} required />
                </Field>
                <Field label="Image height">
                  <input className={inputClass} type="number" min={48} max={4096} value={height} onChange={(event) => setHeight(Number(event.target.value))} required />
                </Field>
                <Field label="Tile count" hint={`At most ${data.settings.max_tasks_per_job} tasks.`}>
                  <input className={inputClass} type="number" min={1} max={500} value={tiles} onChange={(event) => setTiles(Number(event.target.value))} required />
                </Field>
                <Field label="Samples per pixel">
                  <input className={inputClass} type="number" min={1} max={4} value={samples} onChange={(event) => setSamples(Number(event.target.value))} required />
                </Field>
                <Field label="Scene">
                  <select className={inputClass} value={scene} onChange={(event) => setScene(event.target.value as Scene)}>
                    <option value="default">Default</option>
                    <option value="twin">Twin</option>
                  </select>
                </Field>
                <Field label="Quality" hint="Optional label stored with the job.">
                  <select className={inputClass} value={quality} onChange={(event) => setQuality(event.target.value as Quality)}>
                    <option value="draft">Draft</option>
                    <option value="standard">Standard</option>
                    <option value="fine">Fine</option>
                  </select>
                </Field>
              </>
            ) : kind === "image_processing" ? (
              <>
                <Field label="Image file">
                  <input
                    className={inputClass}
                    type="file"
                    accept="image/*"
                    onChange={(event) => setAssetFile(event.target.files?.[0] ?? null)}
                    required
                  />
                </Field>
                <Field label="Operation">
                  <select className={inputClass} value={imageOperation} onChange={(event) => setImageOperation(event.target.value as ImageOperation)}>
                    <option value="grayscale">Grayscale</option>
                    <option value="blur">Blur</option>
                    <option value="edge">Edge</option>
                    <option value="brightness">Brightness</option>
                    <option value="contrast">Contrast</option>
                    <option value="sharpen">Sharpen</option>
                  </select>
                </Field>
                <Field label="Tile count" hint={`At most ${data.settings.max_tasks_per_job} tasks.`}>
                  <input className={inputClass} type="number" min={1} max={500} value={tiles} onChange={(event) => setTiles(Number(event.target.value))} required />
                </Field>
                <Field label="Overlap" hint="Neighbourhood filters usually need 2.">
                  <input className={inputClass} type="number" min={0} max={32} value={overlap} onChange={(event) => setOverlap(Number(event.target.value))} required />
                </Field>
              </>
            ) : kind === "video_processing" ? (
              <>
                <Field label="Video file">
                  <input
                    className={inputClass}
                    type="file"
                    accept="video/*"
                    onChange={(event) => setAssetFile(event.target.files?.[0] ?? null)}
                    required
                  />
                </Field>
                <Field label="Operation">
                  <select className={inputClass} value={videoOperation} onChange={(event) => setVideoOperation(event.target.value as VideoOperation)}>
                    <option value="grayscale">Grayscale</option>
                    <option value="resize_half">Resize half</option>
                    <option value="extract_frames">Extract frames</option>
                  </select>
                </Field>
                <Field label="Frame count">
                  <input className={inputClass} type="number" min={1} max={600} value={frameCount} onChange={(event) => setFrameCount(Number(event.target.value))} required />
                </Field>
                <Field label="FPS">
                  <input className={inputClass} type="number" min={0.1} max={60} step={0.1} value={fps} onChange={(event) => setFps(Number(event.target.value))} required />
                </Field>
                <Field label="Frames per task">
                  <input className={inputClass} type="number" min={1} max={64} value={framesPerTask} onChange={(event) => setFramesPerTask(Number(event.target.value))} required />
                </Field>
                <Field label="Target width">
                  <input className={inputClass} type="number" min={48} max={4096} value={width} onChange={(event) => setWidth(Number(event.target.value))} required />
                </Field>
                <Field label="Target height">
                  <input className={inputClass} type="number" min={48} max={4096} value={height} onChange={(event) => setHeight(Number(event.target.value))} required />
                </Field>
              </>
            ) : null}
            </>
            ) : null}
            <div className="flex gap-2 md:col-span-2">
              <Button type="submit" disabled={pending || executable.length === 0}>
                {pending ? "Saving…" : "Save draft"}
              </Button>
              <Button tone="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {data.jobs.length === 0 ? (
        <Empty title="No jobs yet." body="Add a supported mathematical job, save the draft, then start it. Contributors still have to accept it." />
      ) : (
        data.jobs.map((job) => {
          const pct = job.task_count === 0 ? 0 : Math.round((job.completed_tasks / job.task_count) * 100);
          const fractal = job.kind === "mandelbrot" && job.params ? job.params : null;
          const luminance =
            (job.kind === "render_3d" || job.kind === "image_processing") && job.params && job.completed_tasks > 0
              ? job.params
              : null;
          const rows = pixels[job.id] ?? [];
          const local = baseline[job.id];
          const distributed = job.completed_at ? Date.parse(job.completed_at) - Date.parse(job.created_at) : null;
          const share = new Map<string, number>();
          for (const task of data.tasks) {
            if (task.job_id !== job.id || task.status !== "COMPLETED" || !task.assigned_worker_id) continue;
            share.set(task.assigned_worker_id, (share.get(task.assigned_worker_id) ?? 0) + 1);
          }
          const names = new Map(data.workers.map((worker) => [worker.id, worker.display_name]));
          const paramBits = job.params
            ? [
                job.params.width != null && job.params.height != null ? `${job.params.width}×${job.params.height}` : null,
                job.params.target_width != null && job.params.target_height != null
                  ? `target ${job.params.target_width}×${job.params.target_height}`
                  : null,
                job.params.max_iter != null ? `${job.params.max_iter} iterations` : null,
                job.params.zoom != null ? `zoom ${job.params.zoom}` : null,
                job.params.quality ?? null,
                job.params.samples != null ? `${job.params.samples} samples` : null,
                job.params.scene ? `scene ${job.params.scene}` : null,
                job.params.operation ?? null,
                job.params.overlap != null ? `overlap ${job.params.overlap}` : null,
                job.params.frame_count != null ? `${job.params.frame_count} frames` : null,
                job.params.fps != null ? `${job.params.fps} fps` : null,
                job.params.frames_per_task != null ? `${job.params.frames_per_task}/task` : null,
                job.params.cols != null && job.params.rows != null ? `${job.params.cols * job.params.rows} tiles` : null,
              ].filter(Boolean)
            : [];
          return (
            <Card key={job.id} title={job.name} action={<Pill value={job.paused ? "paused" : job.status} />}>
              <p className="text-sm text-muted">
                {job.project_name ? `${job.project_name} · ` : ""}{kindLabel(job.kind)} · {job.work_mode ?? "automatic"} · {shortId(job.id)} · {job.completed_tasks}/{job.task_count} verified tasks · created {ago(job.created_at, now)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {job.published === false ? (
                  <Button onClick={() => void api.publishJob(job.id, masterToken).then(() => reload()).catch((error: unknown) => reportError(error instanceof Error ? error.message : "Could not start the job."))}>
                    Start job
                  </Button>
                ) : null}
                {job.published && !job.paused ? (
                  <Button tone="ghost" onClick={() => void api.pauseJob(job.id, masterToken).then(() => reload()).catch((error: unknown) => reportError(error instanceof Error ? error.message : "Could not pause the job."))}>
                    Pause job
                  </Button>
                ) : null}
                {job.paused && job.status !== "cancelled" ? (
                  <Button tone="ghost" onClick={() => void api.resumeJob(job.id, masterToken).then(() => reload()).catch((error: unknown) => reportError(error instanceof Error ? error.message : "Could not resume the job."))}>
                    Resume job
                  </Button>
                ) : null}
                {job.status !== "cancelled" && job.status !== "completed" ? (
                  <Button tone="ghost" onClick={() => void api.cancelJob(job.id, masterToken).then(() => reload()).catch((error: unknown) => reportError(error instanceof Error ? error.message : "Could not cancel the job."))}>
                    Cancel job
                  </Button>
                ) : null}
                <Button
                  tone="ghost"
                  onClick={() =>
                    void api
                      .exportJob(job.id, masterToken)
                      .then((blob) => {
                        const url = URL.createObjectURL(blob);
                        const anchor = document.createElement("a");
                        anchor.href = url;
                        anchor.download = `computelink-export-${job.id.slice(0, 8)}.zip`;
                        anchor.click();
                        URL.revokeObjectURL(url);
                      })
                      .catch((error: unknown) => reportError(error instanceof Error ? error.message : "Export failed."))
                  }
                >
                  Export Project
                </Button>
              </div>
              {job.require_owner_verification || (job.imported_completed_units ?? 0) > 0 ? (
                <p className="mt-2 text-xs text-muted">
                  Official verified {job.official_verified_units ?? 0} · awaiting verification {job.awaiting_verification_units ?? 0} ·
                  imported completed {job.imported_completed_units ?? 0} · remaining distributed {job.remaining_distributed_units ?? 0}.
                  Java-validated task completion is separate from owner-verified official progress.
                </p>
              ) : null}
              {job.kind === "hash_chain" || job.kind === "sum_squares" || job.kind === "monte_carlo_pi" ? (
                <p className="mt-1 text-xs text-muted">
                  {job.total_units.toLocaleString()} {job.kind === "monte_carlo_pi" ? "samples" : "steps"} · {job.chunk_size.toLocaleString()} per task · seed {job.seed}
                </p>
              ) : null}
              {paramBits.length > 0 ? (
                <p className="mt-1 text-xs text-muted">{paramBits.join(" · ")}</p>
              ) : null}
              <p className="mt-2 text-xs text-muted">
                {statusLine(data.tasks.filter((task) => task.job_id === job.id))}
              </p>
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
              {fractal ? (
                <div className="mt-4">
                  <p className="mb-2 text-sm text-muted">
                    {rows.length}/{job.task_count} tiles assembled from worker pixels.
                  </p>
                  <FractalCanvas width={fractal.width} height={fractal.height} maxIter={fractal.max_iter ?? 80} tiles={rows} />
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
              {luminance ? (
                <div className="mt-4">
                  <p className="mb-2 text-sm text-muted">
                    {rows.length}/{job.task_count} tiles assembled from worker luminance.
                  </p>
                  <LuminanceCanvas width={luminance.width} height={luminance.height} tiles={rows} />
                </div>
              ) : null}
              {job.assembled?.kind === "monte_carlo_pi" ? (
                <p className="mt-3 text-sm">
                  π estimate {(job.assembled.pi_estimate ?? 0).toFixed(6)} · hits {job.assembled.hits?.toLocaleString()} / samples{" "}
                  {job.assembled.samples?.toLocaleString()}
                </p>
              ) : null}
              {job.assembled?.kind === "video_processing" ? (
                <div className="mt-3 space-y-1 text-sm">
                  <p>{job.assembled.segments?.length ?? 0} segments assembled.</p>
                  {job.assembled.validation_note ? <p className="text-muted">{job.assembled.validation_note}</p> : null}
                </div>
              ) : null}
              {job.assembled?.kind === "hash_chain" || job.assembled?.kind === "sum_squares" || job.assembled?.kind === "monte_carlo_pi" ? (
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
