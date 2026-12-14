import { useEffect, useState } from "react";
import { api } from "../api";
import type { ImportPreview } from "../types";
import { Button, Empty, Pill } from "../ui";
import type { PanelProps } from "./props";

const WORKLOAD_HINTS: Record<string, string> = {
  sum_squares: "Mathematical · completed ranges preserved; remaining ranges distributed",
  hash_chain: "Mathematical · completed ranges preserved; remaining ranges distributed",
  monte_carlo_pi: "Mathematical · completed sample ranges preserved",
  render_3d: "3D rendering · completed tiles preserved; remaining tiles distributed",
  mandelbrot: "Rendering · completed tiles preserved",
  image_processing: "Image · completed regions preserved; remaining regions distributed",
  video_processing: "Video · completed segments preserved; remaining segments distributed",
};

export function ImportWork({ data, masterToken, reload, reportError }: PanelProps) {
  const [rows, setRows] = useState<ImportPreview[]>([]);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function refresh() {
    const list = await api.listImports(data.session.id, masterToken);
    setRows(list);
  }

  useEffect(() => {
    let alive = true;
    void refresh()
      .catch((caught: unknown) => {
        if (alive) reportError(caught instanceof Error ? caught.message : "Could not load imports.");
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.session.id, masterToken]);

  async function onUpload(file: File | null) {
    if (!file) return;
    setBusy(true);
    setMessage("");
    try {
      const next = await api.uploadImportPackage(data.session.id, masterToken, file);
      setPreview(next);
      await refresh();
    } catch (caught) {
      reportError(caught instanceof Error ? caught.message : "Import upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!preview?.validation_ok) return;
    setBusy(true);
    try {
      const result = await api.confirmImport(preview.package_id, masterToken);
      setMessage(result.message);
      setPreview({ ...preview, status: result.status });
      await refresh();
      await reload();
    } catch (caught) {
      reportError(caught instanceof Error ? caught.message : "Confirm import failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-line bg-card/90 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Import Work</h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              Already started a project on another computer or application? Import your project and continue its
              unfinished work using ComputeLink&apos;s distributed contributor network.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center">
            <input
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              disabled={busy}
              onChange={(event) => void onUpload(event.target.files?.[0] ?? null)}
            />
            <span className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-ink">{busy ? "Working…" : "Upload package"}</span>
          </label>
        </div>
        <p className="mt-3 text-xs text-muted">
          Accepts a versioned <code className="text-text">computelink-project</code> ZIP (manifest v1) for math, 3D,
          image, or video workloads. Uploaded scripts and binaries are never executed on the coordinator.
        </p>
      </section>

      {preview ? (
        <section className="rounded-2xl border border-line bg-card/90 p-5 space-y-3" data-testid="import-preview">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Import preview</h3>
            <Pill value={preview.validation_ok ? "Valid" : "Invalid"} />
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted">Project name</dt>
              <dd>{preview.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Workload</dt>
              <dd>{preview.workload}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Total work units</dt>
              <dd>{preview.total_units}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Previously completed</dt>
              <dd>{preview.previously_completed}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Remaining</dt>
              <dd>{preview.remaining}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Continue automatically</dt>
              <dd>{preview.can_continue_automatically ? "Yes" : "Needs fixes"}</dd>
            </div>
          </dl>
          <p className="text-sm text-muted">{WORKLOAD_HINTS[preview.workload] ?? "Compatible importer required for this workload."}</p>
          <p className={`text-sm ${preview.validation_ok ? "text-ok" : "text-bad"}`}>{preview.validation_message}</p>
          {preview.uploaded_files.length > 0 ? (
            <div>
              <p className="text-xs text-muted">Package files</p>
              <ul className="mt-1 max-h-32 overflow-auto text-xs text-muted">
                {preview.uploaded_files.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !preview.validation_ok || preview.status === "confirmed"} onClick={() => void confirm()}>
              Confirm import &amp; create job
            </Button>
          </div>
          {message ? <p className="text-sm text-ok">{message}</p> : null}
        </section>
      ) : null}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Recent imports</h3>
        {rows.length === 0 ? (
          <Empty title="No import packages yet." body="Upload a ComputeLink export ZIP to preview and continue unfinished work." />
        ) : (
          rows.map((row) => (
            <button
              key={row.package_id}
              type="button"
              className="flex w-full items-center justify-between rounded-xl border border-line bg-card/80 px-4 py-3 text-left text-sm hover:border-accent/40"
              onClick={() => setPreview(row)}
            >
              <span>
                {row.name} · {row.workload} · {row.previously_completed}/{row.total_units} done
              </span>
              <Pill value={row.status} />
            </button>
          ))
        )}
      </section>
    </div>
  );
}
