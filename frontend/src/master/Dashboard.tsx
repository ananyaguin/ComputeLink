import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, loadDashboard } from "../api";
import { NetworkField } from "../network";
import { openSocket, type SocketState } from "../socket";
import { clearMaster, loadAccount, loadMaster, saveMaster, type MasterCreds } from "../storage";
import { Button, Field, Icon, Mark, Pill, inputClass, type IconName } from "../ui";
import { Analytics } from "./Analytics";
import { Fleet } from "./Fleet";
import { Jobs } from "./Jobs";
import { Overview } from "./Overview";
import { Recovery } from "./Recovery";
import { Scheduler } from "./Scheduler";
import { SettingsPanel } from "./SettingsPanel";
import { Tasks } from "./Tasks";
import type { PanelProps } from "./props";
import type { Config, DashboardData, MemberSession } from "../types";

const TABS = [
  ["overview", "Overview", "overview"],
  ["fleet", "Worker Fleet", "fleet"],
  ["jobs", "Job Management", "jobs"],
  ["tasks", "Task Distribution", "tasks"],
  ["scheduler", "AI Scheduler", "scheduler"],
  ["recovery", "Failure Recovery", "recovery"],
  ["analytics", "Analytics", "analytics"],
  ["settings", "Settings", "settings"],
] as const;

type TabId = (typeof TABS)[number][0];

function isTab(value: string): value is TabId {
  return TABS.some(([id]) => id === value);
}

function readTab(): TabId {
  const value = window.location.hash.replace("#", "");
  return isTab(value) ? value : "overview";
}

function tabTitle(tab: TabId): string {
  const found = TABS.find(([id]) => id === tab);
  return found ? found[1] : "Overview";
}

export const LEGACY_SESSION_MESSAGE =
  "This saved session belongs to the previous coordinator and cannot be reopened through the current Java backend. Please create a new session.";

function socketCopy(state: SocketState): string {
  switch (state) {
    case "open":
      return "Live";
    case "connecting":
      return "Connecting";
    case "closed":
      return "Reconnecting";
    case "unauthorized":
      return "Rejected";
    default: {
      const unexpected: never = state;
      return unexpected;
    }
  }
}

export function Dashboard() {
  const [creds, setCreds] = useState<MasterCreds | null>(() => loadMaster());
  const credsRef = useRef(creds);
  credsRef.current = creds;
  const [data, setData] = useState<DashboardData | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<TabId>(readTab);
  const [now, setNow] = useState(() => Date.now());
  const [socketState, setSocketState] = useState<SocketState>("connecting");
  const [creating, setCreating] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  const reportError = useCallback((message: string) => setError(message), []);

  const applyCreds = useCallback((next: MasterCreds) => {
    saveMaster(next);
    credsRef.current = next;
    setCreds(next);
    setError("");
  }, []);

  useEffect(() => {
    document.title = data ? `ComputeLink · ${data.session.name}` : "ComputeLink";
  }, [data]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (creds) return;
    let alive = true;
    api
      .config()
      .then((next) => {
        if (alive) setConfig(next);
      })
      .catch((caught: unknown) => {
        if (alive) setError(caught instanceof Error ? caught.message : "The coordinator is unreachable.");
      });
    return () => {
      alive = false;
    };
  }, [creds]);

  useEffect(() => {
    if (!creds) return;
    let alive = true;
    let generation = 0;
    let poll = 0;
    let closeSocket = () => {};
    const stop = () => {
      alive = false;
      generation += 1;
      if (poll !== 0) {
        window.clearInterval(poll);
        poll = 0;
      }
      closeSocket();
      closeSocket = () => {};
    };
    const load = async () => {
      if (!alive) return;
      const ticket = ++generation;
      try {
        const next = await loadDashboard(creds.sessionId, creds.masterToken);
        if (!alive || ticket !== generation) return;
        setData(next);
        setError("");
      } catch (caught) {
        if (!alive) return;
        if (caught instanceof ApiError && caught.status === 401) {
          stop();
          const current = credsRef.current;
          if (current && current.sessionId === creds.sessionId && current.masterToken === creds.masterToken) {
            clearMaster();
            credsRef.current = null;
            setData(null);
            setCreds(null);
            setError(LEGACY_SESSION_MESSAGE);
          }
          return;
        }
        if (ticket !== generation) return;
        setError(caught instanceof Error ? caught.message : "Could not load the session.");
      }
    };
    closeSocket = openSocket(
      creds.sessionId,
      { role: "master", master_token: creds.masterToken },
      () => void load(),
      (state) => {
        if (!alive) return;
        setSocketState(state);
        if (state === "unauthorized") setError("The master token was rejected.");
      },
    );
    void load();
    poll = window.setInterval(() => void load(), 4000);
    return () => stop();
  }, [creds?.sessionId, creds?.masterToken]);

  function select(next: TabId) {
    setTab(next);
    window.history.replaceState(null, "", `#${next}`);
  }

  function forget() {
    clearMaster();
    setCreds(null);
    setData(null);
    setError("");
    setDialogOpen(false);
    window.history.replaceState(null, "", "/");
  }

  if (!creds) {
    return (
      <Welcome
        config={config}
        error={error}
        creating={creating}
        dialogOpen={dialogOpen}
        onOpen={() => setDialogOpen(true)}
        onClose={() => setDialogOpen(false)}
        onCreate={async (name, description) => {
          setCreating(true);
          try {
            const created = await api.createSession(name, description, loadAccount()?.token);
            applyCreds({
              sessionId: created.session.id,
              masterToken: created.master_token,
              joinUrl: created.join_url,
            });
            setTab("overview");
            window.history.replaceState(null, "", "#overview");
          } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Could not create a session.");
          } finally {
            setCreating(false);
          }
        }}
        onRestore={(sessionId, masterToken) => {
          applyCreds({ sessionId, masterToken, joinUrl: "" });
        }}
      />
    );
  }

  const panels: PanelProps | null = data
    ? {
        data,
        now,
        masterToken: creds.masterToken,
        joinUrl: creds.joinUrl,
        socketState,
        reload: async () => {
          const next = await loadDashboard(creds.sessionId, creds.masterToken);
          setData(next);
        },
        setJoinUrl: (joinUrl) => applyCreds({ ...creds, joinUrl }),
        reportError,
        onForget: forget,
      }
    : null;

  return (
    <div className="min-h-screen md:grid" style={{ gridTemplateColumns: collapsed ? "76px minmax(0,1fr)" : "232px minmax(0,1fr)" }}>
      <aside className="border-line bg-panel/80 backdrop-blur md:min-h-screen md:border-r">
        <div className="flex items-center gap-3 px-4 py-4">
          <Mark className="h-8 w-8 shrink-0" />
          {collapsed ? null : (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">ComputeLink</p>
              <p className="text-xs text-muted">Master</p>
            </div>
          )}
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-3 md:flex-col">
          {TABS.map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => select(id)}
              className={`flex items-center gap-2 rounded-xl px-3 py-2 text-left text-sm whitespace-nowrap transition ${
                tab === id ? "bg-accent text-ink" : "text-muted hover:bg-elevated hover:text-text"
              }`}
            >
              <Icon name={icon as IconName} />
              <span className={collapsed ? "md:sr-only" : ""}>{label}</span>
            </button>
          ))}
        </nav>
        <button
          type="button"
          className="m-3 hidden rounded-xl border border-line px-3 py-2 text-xs text-muted hover:text-text md:block"
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? "»" : "Collapse"}
        </button>
      </aside>
      <main className="min-w-0 px-4 py-4 md:px-6">
        <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold">{tabTitle(tab)}</h1>
              <p className="text-xs text-muted">{data ? data.session.name : "Loading session"}</p>
            </div>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-xs font-semibold text-ink sm:hidden" title="Master">
              M
            </span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto text-xs">
            {data ? <Pill value={data.session.status} /> : null}
            <span className="rounded-full border border-line bg-card px-2.5 py-1 text-muted">
              {data ? data.session.connected_workers : "—"} connected
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-muted">
              <span
                className={`h-1.5 w-1.5 rounded-full ${socketState === "open" ? "live-dot bg-cyan" : socketState === "connecting" ? "bg-warn" : "bg-bad"}`}
              />
              {socketCopy(socketState)}
            </span>
            <button
              type="button"
              className="rounded-full border border-line bg-card px-2.5 py-1 text-muted hover:text-text"
              onClick={() => select("overview")}
            >
              {data ? data.events.length : 0} {data?.events.length === 1 ? "event" : "events"}
            </button>
            <span className="hidden h-8 w-8 items-center justify-center rounded-full bg-accent text-xs font-semibold text-ink sm:flex" title="Master">
              M
            </span>
          </div>
        </header>
        {error ? (
          <p role="alert" className="mb-4 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">
            {error}
          </p>
        ) : null}
        {panels ? <Panel tab={tab} props={panels} /> : <p className="text-sm text-muted">Loading session data…</p>}
      </main>
    </div>
  );
}

function Panel({ tab, props }: { tab: TabId; props: PanelProps }) {
  switch (tab) {
    case "overview":
      return <Overview {...props} />;
    case "fleet":
      return <Fleet {...props} />;
    case "jobs":
      return <Jobs {...props} />;
    case "tasks":
      return <Tasks {...props} />;
    case "scheduler":
      return <Scheduler {...props} />;
    case "recovery":
      return <Recovery {...props} />;
    case "analytics":
      return <Analytics {...props} />;
    case "settings":
      return <SettingsPanel {...props} />;
    default: {
      const unexpected: never = tab;
      return unexpected;
    }
  }
}

function Welcome({
  config,
  error,
  creating,
  dialogOpen,
  onOpen,
  onClose,
  onCreate,
  onRestore,
}: {
  config: Config | null;
  error: string;
  creating: boolean;
  dialogOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  onCreate: (name: string, description: string) => Promise<void>;
  onRestore: (sessionId: string, masterToken: string) => void;
}) {
  const [name, setName] = useState("Lab session");
  const [description, setDescription] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [masterToken, setMasterToken] = useState("");
  const [restoreOpen, setRestoreOpen] = useState(false);

  return (
    <main className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 opacity-80">
        <NetworkField />
      </div>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_420px_at_50%_20%,rgb(66_191_255/0.08),transparent_60%)]" />
      <div className="relative mx-auto flex min-h-screen max-w-5xl flex-col px-6 py-8">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Mark />
            <div>
              <p className="text-sm font-semibold">ComputeLink</p>
              <p className="text-xs text-muted">Intelligent Distributed Computing</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-line bg-card/80 px-3 py-1 text-xs text-muted backdrop-blur">
            <span className={`h-1.5 w-1.5 rounded-full ${config ? "bg-ok" : error ? "bg-bad" : "bg-warn"}`} />
            {config ? "Coordinator reachable" : error ? "Coordinator unreachable" : "Checking coordinator"}
          </span>
        </header>
        <div className="flex flex-1 flex-col items-start justify-center py-16">
          <h1 className="max-w-xl text-4xl font-semibold tracking-tight sm:text-5xl">Your Computing Power. Connected.</h1>
          <p className="mt-4 max-w-lg text-base text-muted">
            An owner creates a session. Contributors join with an invitation, consent, and then run tasks in their own browsers. Java assigns the work and checks the results. The Python service only recommends a worker.
          </p>
          <p className="mt-3 max-w-lg text-sm text-muted">
            This does not pool the RAM or GPU memory of other computers. A closed browser stops computing and cannot receive new tasks. A result already running can be saved on that device and sent after it reconnects.
          </p>
          <a className="mt-6 text-sm text-muted underline-offset-2 hover:text-text hover:underline" href="/account">
            Register or log in
          </a>
          <AccountSessions />
          <Button className="mt-8 px-5 py-3" onClick={onOpen}>
            Create Computing Session
          </Button>
          <button type="button" className="mt-4 text-sm text-muted underline-offset-2 hover:text-text hover:underline" onClick={() => setRestoreOpen((open) => !open)}>
            Open an existing session
          </button>
          {restoreOpen ? (
            <form
              className="mt-4 w-full max-w-md space-y-3 rounded-2xl border border-line bg-card/90 p-4 backdrop-blur"
              onSubmit={(event) => {
                event.preventDefault();
                onRestore(sessionId.trim(), masterToken.trim());
              }}
            >
              <Field label="Session ID">
                <input className={inputClass} value={sessionId} onChange={(event) => setSessionId(event.target.value)} required />
              </Field>
              <Field label="Master token">
                <input className={inputClass} value={masterToken} onChange={(event) => setMasterToken(event.target.value)} required />
              </Field>
              <Button type="submit" tone="ghost">
                Open session
              </Button>
            </form>
          ) : null}
          {error && !dialogOpen ? (
            <p role="alert" className="mt-4 max-w-lg text-sm text-bad">
              {error}
            </p>
          ) : null}
        </div>
      </div>
      {dialogOpen ? (
        <div className="fixed inset-0 z-20 flex items-end justify-center bg-ink/70 p-4 sm:items-center" onClick={onClose}>
          <form
            className="w-full max-w-md space-y-4 rounded-2xl border border-line bg-card p-5 shadow-[0_20px_60px_rgb(0_0_0/0.35)]"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              void onCreate(name, description);
            }}
          >
            <div>
              <h2 className="text-lg font-semibold">New session</h2>
              <p className="mt-1 text-sm text-muted">Name the session. A description is optional.</p>
            </div>
            <Field label="Session name">
              <input className={inputClass} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} required />
            </Field>
            <Field label="Short description">
              <input className={inputClass} value={description} maxLength={160} onChange={(event) => setDescription(event.target.value)} />
            </Field>
            {error ? (
              <p role="alert" className="text-sm text-bad">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button tone="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? "Creating…" : "Create Session"}
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </main>
  );
}

function AccountSessions() {
  const account = loadAccount();
  const token = account?.token ?? "";
  const [rows, setRows] = useState<MemberSession[]>([]);
  useEffect(() => {
    if (!token) return;
    let live = true;
    void api.mySessions(token)
      .then((next) => {
        if (live) setRows(next);
      })
      .catch(() => {
        if (live) setRows([]);
      });
    return () => {
      live = false;
    };
  }, [token]);

  if (!account) return null;
  const created = rows.filter((row) => row.status === "created").length;
  const active = rows.filter((row) => row.status === "active").length;
  return (
    <section className="mt-8 w-full max-w-2xl rounded-2xl border border-line bg-card/90 p-4 backdrop-blur">
      <p className="text-sm">
        {account.displayName} · {account.email}
      </p>
      <p className="mt-1 text-xs text-muted">
        {created} created · {active} active · {rows.length} memberships
      </p>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No sessions for this account yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="text-sm">
              {row.name} · {row.role.toLowerCase()} · {row.status} · {row.online} online · {row.offline} offline · {row.pending_tasks} pending · {row.running_tasks} running · {row.completed_tasks} completed · {row.failed_tasks} failed
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
