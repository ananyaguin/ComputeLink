import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, loadDashboard } from "../api";
import { openSocket, type SocketState } from "../socket";
import { clearAccount, clearMaster, loadAccount, loadMaster, saveMaster, type MasterCreds } from "../storage";
import { BrandMark, Button, Field, Icon, Pill, Skeleton, inputClass, type IconName } from "../ui";
import { Analytics } from "./Analytics";
import { Assistant } from "./Assistant";
import { BenchmarkLab } from "./BenchmarkLab";
import { Fleet } from "./Fleet";
import { ImportWork } from "./ImportWork";
import { Jobs } from "./Jobs";
import { Overview } from "./Overview";
import { Recovery } from "./Recovery";
import { Reviews } from "./Reviews";
import { Scheduler } from "./Scheduler";
import { SettingsPanel } from "./SettingsPanel";
import { Tasks } from "./Tasks";
import type { PanelProps } from "./props";
import type { Config, DashboardData, MemberSession } from "../types";

const TABS = [
  ["overview", "Overview", "overview"],
  ["fleet", "Contributors", "fleet"],
  ["scheduler", "Live Network", "scheduler"],
  ["assistant", "AI Intelligence", "scheduler"],
  ["benchmark", "Benchmark Lab", "analytics"],
  ["recovery", "Recovery Lab", "recovery"],
  ["jobs", "Workloads", "jobs"],
  ["import", "Import Work", "jobs"],
  ["tasks", "Task Monitor", "tasks"],
  ["reviews", "Review Queue", "analytics"],
  ["analytics", "Results", "analytics"],
  ["settings", "Settings", "settings"],
] as const;

type TabId = (typeof TABS)[number][0];

function ProfileMenu({ onLeave }: { onLeave: () => void }) {
  const account = loadAccount();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const letter = (account?.displayName || account?.email || "M").trim().slice(0, 1).toUpperCase() || "M";

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function leave() {
    setOpen(false);
    if (!account) {
      onLeave();
      return;
    }
    void api.logout(account.token).finally(() => {
      clearAccount();
      onLeave();
    });
  }

  return (
    <div className="relative shrink-0" ref={root}>
      <button
        type="button"
        className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-xs font-semibold text-ink shadow-[0_0_16px_rgb(66_205_176/0.35)]"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={account ? `Account menu for ${account.displayName}` : "Account menu"}
        onClick={() => setOpen((value) => !value)}
      >
        {letter}
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Account"
          className="absolute right-0 z-40 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-card p-3 text-sm shadow-lg"
        >
          {account ? (
            <div className="px-2 pb-2">
              <p className="font-medium">{account.displayName}</p>
              <p className="truncate text-xs text-muted">{account.email}</p>
            </div>
          ) : (
            <p className="px-2 pb-2 text-muted">No account is signed in. This browser only holds the session token.</p>
          )}
          <a role="menuitem" className="block rounded-lg px-2 py-2 hover:bg-elevated" href="/account">
            Account
          </a>
          <button type="button" role="menuitem" className="mt-1 w-full rounded-lg px-2 py-2 text-left hover:bg-elevated" onClick={leave}>
            Log out
          </button>
        </div>
      ) : null}
    </div>
  );
}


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
    document.title = data ? `SWARM AI · ${data.session.name}` : "SWARM AI";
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
    <div className="min-h-screen md:grid" style={{ gridTemplateColumns: collapsed ? "76px minmax(0,1fr)" : "240px minmax(0,1fr)" }}>
      <aside className="glass-nav border-r border-line md:min-h-screen">
        <div className="flex items-center gap-3 px-4 py-5">
          {collapsed ? (
            <BrandMark className="justify-center" markClassName="h-8 w-8 shrink-0" titleClassName="sr-only" />
          ) : (
            <BrandMark subtitle="Owner control center" />
          )}
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-3 md:flex-col md:gap-0.5">
          {TABS.map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => select(id)}
              className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm whitespace-nowrap transition ${
                tab === id ? "nav-item-active" : "text-muted hover:bg-elevated/70 hover:text-text"
              }`}
            >
              <Icon name={icon as IconName} />
              <span className={collapsed ? "md:sr-only" : ""}>{label}</span>
            </button>
          ))}
        </nav>
        <button
          type="button"
          className="m-3 hidden rounded-xl border border-line px-3 py-2 text-xs text-muted hover:border-accent/30 hover:text-text md:block"
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? "»" : "Collapse"}
        </button>
      </aside>
      <main className="min-w-0 px-4 py-4 md:px-6">
        <header className="glass-panel mb-5 flex flex-col gap-3 rounded-2xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-accent/80">Owner dashboard</p>
            <h1 className="text-lg font-semibold tracking-tight">{tabTitle(tab)}</h1>
            <p className="text-xs text-muted">{data ? data.session.name : "Loading session"}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 items-center gap-2 overflow-x-auto text-xs">
              {data ? <Pill value={data.session.status} /> : null}
              <span className="rounded-full border border-line bg-elevated/60 px-2.5 py-1 text-muted">
                {data ? data.session.connected_workers : "—"} connected
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated/60 px-2.5 py-1 text-muted">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${socketState === "open" ? "live-dot bg-accent" : socketState === "connecting" ? "bg-warn" : "bg-bad"}`}
                />
                {socketCopy(socketState)}
              </span>
              <button
                type="button"
                className="rounded-full border border-line bg-elevated/60 px-2.5 py-1 text-muted hover:border-accent/40 hover:text-text"
                onClick={() => select("overview")}
              >
                {data ? data.events.length : 0} {data?.events.length === 1 ? "event" : "events"}
              </button>
            </div>
            <Button onClick={() => select("import")}>Import Work</Button>
            <ProfileMenu onLeave={forget} />
          </div>
        </header>
        {error ? (
          <p role="alert" className="fixed right-4 bottom-4 z-30 max-w-sm rounded-xl border border-bad/40 bg-card px-3 py-2 text-sm text-bad shadow-lg">
            {error}
          </p>
        ) : null}
        {panels ? (
          <div className="page-enter">
            <Panel tab={tab} props={panels} />
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3" aria-busy="true" aria-label="Loading session">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        )}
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
    case "import":
      return <ImportWork {...props} />;
    case "tasks":
      return <Tasks {...props} />;
    case "reviews":
      return <Reviews {...props} />;
    case "scheduler":
      return <Scheduler {...props} />;
    case "assistant":
      return <Assistant {...props} />;
    case "benchmark":
      return <BenchmarkLab {...props} />;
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
    <main className="min-h-screen">
      <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-6 py-8">
        <header className="glass-panel flex items-center justify-between gap-4 rounded-2xl px-4 py-3">
          <BrandMark markClassName="h-9 w-9 shrink-0" subtitle="Distributed browser computing" />
          <div className="flex items-center gap-3">
            <a className="text-sm text-muted underline-offset-2 hover:text-accent hover:underline" href="/account">
              Register or log in
            </a>
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-elevated/50 px-3 py-1 text-xs text-muted">
              <span className={`h-1.5 w-1.5 rounded-full ${config ? "bg-accent" : error ? "bg-bad" : "bg-warn"}`} />
              {config ? "Coordinator reachable" : error ? "Coordinator unreachable" : "Checking coordinator"}
            </span>
          </div>
        </header>
        <div className="infra-hero relative mt-8 overflow-hidden rounded-3xl border border-line px-6 py-12 sm:px-10">
          <div className="relative z-10">
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-accent">Infrastructure platform</p>
            <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
              <span className="tracking-[0.04em]">SWARM</span> <span className="text-accent">AI</span>
            </h1>
            <p className="mt-2 max-w-xl text-lg text-text/90">Your Computing Power. Connected.</p>
            <p className="mt-4 max-w-2xl text-base leading-7 text-muted">
              An owner creates a session. Contributors open an invitation, consent, and run tasks in their own browsers. Java assigns the work and checks every result. Python only recommends a worker.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button className="px-5 py-3" onClick={onOpen}>
                Create Computing Session
              </Button>
              <a className="rounded-xl border border-line bg-elevated/40 px-5 py-3 text-sm font-semibold hover:border-accent/40" href="/account">
                Open an account
              </a>
            </div>
          </div>
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          <Info title="How work moves" body="Java splits a job into tasks, leases each one to a consented worker, and accepts a result only from the worker that holds the lease." />
          <Info title="What each person does" body="The owner starts, pauses, and completes a session. A contributor sets a task limit, then pauses, resumes, or leaves." />
          <Info title="What stays on one device" body="RAM and GPU memory are not pooled. A closed browser stops. Offline mode does not receive new tasks. A finished result can be sent after reconnect." />
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <Info title="Workloads" body="Hash chain, Mandelbrot tiles, and sum of squares. Java recomputes the chain, samples the tile, and checks the sum against a closed form." />
          <Info title="Scheduling" body="The Python service can rank workers from measured or clearly labeled synthetic rows. If it is down, Java keeps assigning." />
          <Info title="Checkpoints" body="Hash chain and sum of squares can resume from a checked integer state. A Mandelbrot tile restarts. Its row checksum is stored, not the pixels." />
          <Info title="Architecture" body="The browser runs a supported task. Java leases it and checks the result. Python may rank workers. It cannot assign a task." />
          <Info title="Security" body="Join links expire. A contributor consents before work starts and can leave. Worker tokens are not the owner token." />
        </div>
        <AccountSessions />
        <button type="button" className="mt-4 text-sm text-muted underline-offset-2 hover:text-accent hover:underline" onClick={() => setRestoreOpen((open) => !open)}>
          Open an existing session
        </button>
        {restoreOpen ? (
          <form
            className="glass-panel mt-4 w-full max-w-md space-y-3 rounded-2xl p-4"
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
        <footer className="mt-10 border-t border-line py-6 text-xs leading-5 text-muted">
          SWARM AI runs in the browser you leave open. It does not keep computing after that browser closes, and it does not combine the memory of several machines into one.
        </footer>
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

function Info({ title, body }: { title: string; body: string }) {
  return (
    <section className="card-lift surface-card rounded-2xl px-4 py-4">
      <h2 className="text-sm font-semibold text-text">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-muted">{body}</p>
    </section>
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
