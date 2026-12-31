"use client";

// The /admin overnight module: Supabase email/password sign-in, then a
// control panel that replaces the Telegram morning brief. Live panels
// (radar, stocks, weather, GitHub) fetch through /api/admin/* with the user
// session; the overnight panel reads admin_reports directly with RLS.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, LogOut, RefreshCw } from "lucide-react";
import { browserSupabase } from "@/lib/admin/browser";
import AdminFleetPanel from "@/components/AdminFleetPanel";
import AdminFinanceWorkspace from "@/components/AdminFinanceWorkspace";
import AdminTabs from "@/components/AdminTabs";
import { tabForHash, tabFaults } from "@/lib/admin/tabs.mjs";
import { validFinancePayload, financeFailure, cronFailure, financeExtensions, type FinancePayload } from "@/lib/admin/finance.mjs";
import type {
  AdminReport,
  GithubPayload,
  RadarPayload,
  StockPayload,
  WeatherPayload,
} from "@/lib/admin/types";
import AdminField from "@/components/AdminField";
import AdminPackages from "@/components/AdminPackages";
import AdminGithub from "@/components/AdminGithub";
import { fetchJsonWithRetry } from "@/lib/admin/fetch-json-with-retry.mjs";
import { startReportsRead } from "@/lib/admin/reports-read.mjs";
import { applyCurrentResult } from "@/lib/admin/apply-current-result.mjs";
import { GITHUB_CLIENT_TIMEOUT_MS } from "@/lib/admin/timeout-limits.mjs";
import { createRequestCoordinator, githubRefreshErrorFor, githubFailure, weatherFailure, weatherRefreshErrorFor, weatherExpired, payloadRefreshError, retainSuccessfulPayload } from "@/lib/admin/dashboard-state.mjs";
import AdminDetailDialog, { type AdminDetail } from "@/components/AdminDetailDialog";
import { stockDetail, weatherDetail, financeDetail, scheduledJobDetail, saxoSourceStatus } from "@/lib/admin/detail-content.mjs";
import { radarEditionStale } from "@/lib/radar/publication";
import { overnightReports, overnightReportText, todaysCalendar, calendarFetchTime, calendarText, calendarCellLabel, calendarTitleText, reportCountText, nightLabel } from "@/lib/admin/reports.mjs";
import { latestPackages, packagesStale, packagesBoardValue, packagesBoardSub, packagesCadence, packagesDropText, packagesMetaText } from "@/lib/admin/packages.mjs";
import StatsCard from "@/components/admin/StatsCard";
import ListRow from "@/components/admin/ListRow";
import PanelShell from "@/components/admin/PanelShell";
import StatusBadge from "@/components/admin/StatusBadge";
import EmptyState from "@/components/admin/EmptyState";
import AgendaList from "@/components/admin/AgendaList";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type SessionShape = {
  access_token: string;
  user: { id: string; email?: string | null };
} | null;

type CronJob = { id: string; name: string; kind: "maintenance" | "information"; enabled: boolean; status: string; lastRun: string | null; nextRun: string | null; reference: string | null; referenceType: "session" | "run" | "job" | null; summary: string; details: string | null };
type CronPayload = { generatedAt: string; jobs: CronJob[]; limitations: string[] };

const FINANCE_ENDPOINT = "https://gimle.tail3e4ba0.ts.net/finance/report";
const CRON_ENDPOINT = "https://gimle.tail3e4ba0.ts.net/finance/cron-status";
const ACTUAL_URL = "https://gimle.tail3e4ba0.ts.net:8447";

type Phase = "boot" | "anon" | "auth" | "cfg";
type ModuleState = "loading" | "ok" | "error";

const MONO = "font-mono";
const TRACK = "uppercase tracking-[0.18em]";

function cphNow(full = false): string {
  return new Date().toLocaleString("en-GB", {
    timeZone: "Europe/Copenhagen",
    weekday: full ? "short" : undefined,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: full ? "2-digit" : undefined,
  });
}

function cphDate(): string {
  return new Date().toLocaleDateString("en-GB", {
    timeZone: "Europe/Copenhagen",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

// ISO Copenhagen calendar day, used to compare against a report's night.
function cphIsoDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Copenhagen",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", {
    timeZone: "Europe/Copenhagen",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function changeCell(pct: number) {
  if (!Number.isFinite(pct)) return <span className="text-muted-foreground/60">--</span>;
  const up = pct >= 0;
  return (
    <span className={`${MONO} text-xs tabular-nums ${up ? "text-emerald-400/90" : "text-rose-400/90"}`}>
      {up ? "▲" : "▼"} {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

// One shared definition of job status handling: known statuses, failed and
// unknown detection, and the counts the Cron tile shows. Matching stays
// case-insensitive; an enabled job literally "unknown" with no lastRun has
// simply not run yet and is never counted.
const KNOWN_JOB_STATUSES = ["ok", "success", "succeeded", "idle", "paused", "disabled", "running", "overdue", "error", "failed", "failure"];
const failedJob = (status: string) => ["error", "failed", "failure"].includes(status.toLowerCase());
function cronHealth(jobs: CronJob[] | undefined | null) {
  const enabled = (jobs ?? []).filter(job => job.enabled);
  const failed = enabled.filter(job => failedJob(job.status)).length;
  const unknown = enabled.filter(job => !failedJob(job.status) && !KNOWN_JOB_STATUSES.includes(job.status.toLowerCase()) && (job.status.toLowerCase() !== "unknown" || job.lastRun)).length;
  return { failed, unknown };
}
// The Overview "Cron" tile text and state, shared by the board literal and
// tests. Unknown counts append " · N unknown"; failed wording is unchanged.
// State is error on a fetch error, a failed job or a counted unknown job;
// loading only while no data and no error exists.
function cronCellText(failed: number, unknown: number) {
  return `${failed} failed ${failed === 1 ? "job" : "jobs"}${unknown ? ` · ${unknown} unknown` : ""}`;
}
function cronCellState(cronError: string | null, failed: number, unknown: number, hasData: boolean): ModuleState {
  return cronError || failed || unknown ? "error" : hasData ? "ok" : "loading";
}
function statusState(data: { status: string } | null): ModuleState {
  if (data === null) return "loading";
  return data.status === "ok" ? "ok" : "error";
}

function stateWord(state: ModuleState) {
  return state === "ok" ? "OK" : state === "error" ? "FAULT" : "SYNC";
}

function Dot({ state }: { state: ModuleState }) {
  const cls =
    state === "ok"
      ? "bg-emerald-400/90"
      : state === "error"
        ? "bg-rose-400/90"
        : "animate-pulse bg-muted-foreground/40";
  return <span aria-hidden className={`inline-block h-1.5 w-1.5 shrink-0 ${cls}`} />;
}

function Sparkline({ values, up }: { values: number[]; up: boolean }) {
  if (values.length < 2) return <span className="inline-block h-[18px] w-16 align-middle" />;
  const w = 64;
  const h = 18;
  const pad = 1.5;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => {
      const x = pad + (i / (values.length - 1)) * (w - 2 * pad);
      const y = h - pad - ((v - min) / span) * (h - 2 * pad);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const last = pts.split(" ").pop()!.split(",");
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden
      className={`shrink-0 ${up ? "text-emerald-400/70" : "text-rose-400/70"}`}
    >
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1} />
      <circle cx={last[0]} cy={last[1]} r={1.5} fill="currentColor" />
    </svg>
  );
}

function Chip({ label, on }: { label: string; on: boolean }) {
  return (
    <span
      className={`border px-3 py-1.5 ${MONO} text-[11px] ${TRACK} ${
        on ? "border-emerald-400/40 text-emerald-400/90" : "border-rose-400/40 text-rose-400/90"
      }`}
    >
      {label}: {on ? "OK" : "NO"}
    </span>
  );
}


function Panel({
  eyebrow, title, meta, state, error, children, className = "", loading = false, ready,
  keepChildren = false, loadingFields = ["Waiting for source data"],
}: {
  eyebrow: string; title?: string; meta?: string | null; state: ModuleState; error?: string | null; children: ReactNode; className?: string; loading?: boolean; ready: boolean; keepChildren?: boolean; loadingFields?: string[];
}) {
  const isLoading = loading || state === "loading";
  // PanelShell renders the id-bearing landmark element itself (the shared
  // Card renders a div) and supplies the shadcn card surface inside it. The
  // frame classes live on PanelShell: "admin-panel border border-border bg-card".
  return <PanelShell
    id={`admin-${eyebrow.toLowerCase()}`}
    className={className}
    eyebrow={eyebrow}
    title={title}
    meta={meta ?? undefined}
    right={<span className="mt-1 inline-flex items-center gap-1.5"><Dot state={state} /><span className={`${MONO} text-[10px] text-foreground`}>{stateWord(state)}</span></span>}
  >
    {!ready && state === "loading" ? <div role="status" aria-label={`Loading ${eyebrow} data`} className="space-y-3 text-sm text-muted-foreground"><span className="sr-only">Loading {eyebrow} data</span>{loadingFields.map(text => <AdminField key={text} text={text} loading />)}</div>
      : !ready && state === "error" ? <p role="status" className="text-sm text-foreground">Unavailable: {error ?? "source error"}</p>
      : <>{error && ready ? <p role="status" className="mb-4 border-l-2 border-amber-400 pl-3 text-sm text-foreground">Refresh unavailable ({error}); showing last available data.</p> : null}{isLoading && ready ? <p role="status" className="mb-4 text-xs text-muted-foreground">Updating; showing last available data.</p> : null}</>}
    {keepChildren || ready || state === "ok" ? <>{children}</> : null}
  </PanelShell>;
}

type BoardCell = {
  code: string;
  state: ModuleState;
  value: string;
  sub: string;
  href: string;
};

function Board({ cells }: { cells: BoardCell[] }) {
  return (
    <nav aria-label="Dashboard sections"><div className="admin-overview" role="group" aria-label="Source overview">
      {cells.map((c) => (
        <StatsCard
          key={c.code}
          code={c.code}
          state={c.state}
          stateLabel={stateWord(c.state)}
          value={<AdminField text={c.value} loading={c.state === "loading"} />}
          sub={c.sub}
          href={c.href}
          headerClassName="flex flex-wrap items-center justify-between gap-x-2 gap-y-1"
          valueClassName="admin-board-value mt-2 text-sm leading-5"
        />
      ))}
    </div></nav>
  );
}

async function fetchFinanceReport(token: string, signal?: AbortSignal): Promise<FinancePayload> {
  const result = await fetchJsonWithRetry(FINANCE_ENDPOINT, { cache: "no-store", headers: { Authorization: `Bearer ${token}` }, signal });
  if (!result.response.ok) throw new Error(`HTTP ${result.response.status}`);
  if (!validFinancePayload(result.body)) throw new Error("Unexpected finance report format");
  return financeExtensions(result.body);
}

async function refreshFinance(token: string, signal?: AbortSignal): Promise<FinancePayload> {
  const response = await fetch(FINANCE_ENDPOINT.replace("/report", "/refresh"), {
    method: "POST", cache: "no-store", headers: { Authorization: `Bearer ${token}` }, signal,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload: unknown = await response.json();
  if (!validFinancePayload(payload)) throw new Error("Unexpected finance report format");
  return financeExtensions(payload);
}

function CronSidebar({ data, error, openDetail }: { data: CronPayload | null; error: string | null; openDetail: (detail: AdminDetail, opener: HTMLElement) => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [showPaused, setShowPaused] = useState(false);
  const visible = (data?.jobs ?? []).filter(job => job.enabled || showPaused);
  async function copy(ref: string) { try { await navigator.clipboard.writeText(ref); setCopied(ref); window.setTimeout(() => setCopied(null), 1600); } catch { setCopied("unavailable"); } }
  // The eyebrow and title sizes and the header/body padding are the ones this
  // panel has always used; the shared frame defaults are the other panels'.
  return <PanelShell
    as="aside"
    id="admin-cron"
    aria-label="Scheduled jobs"
    eyebrow="Scheduler"
    eyebrowClassName="text-[10px] tracking-[0.18em]"
    title="Cron status"
    titleClassName="text-sm tracking-normal"
    meta={data ? fmtTime(data.generatedAt) : "--:--"}
    metaClassName="text-[10px]"
    headerClassName="border-b-0 pb-3"
    bodyClassName="px-4 pb-4"
  >
    {error ? <p role="status" className={`${MONO} mt-3 text-xs text-rose-300`}>Status unavailable: {error}{data ? " · showing previous data" : ""}</p> : null}
    {!data && !error ? <div className="mt-4 space-y-3 text-sm text-muted-foreground" role="status" aria-label="Loading scheduled jobs"><AdminField text="Loading scheduled jobs" loading /><AdminField text="Waiting for next run times" loading /></div> : null}
    {data ? <>
      <div className="mt-3 space-y-3">{visible.map(job => {
        const overdue = job.enabled && job.nextRun && new Date(job.nextRun).getTime() < Date.now() && job.status !== "running";
        const running = job.status.toLowerCase() === "running";
        const status = job.status.toLowerCase();
        const failed = failedJob(status);
        const unknown = !KNOWN_JOB_STATUSES.includes(status);
        // An enabled job literally "unknown" that has never run has simply
        // not run yet; any other unrecognised value stays "UNKNOWN · <value>"
        // so the raw value is still visible.
        const label = !job.enabled ? "PAUSED" : running ? "RUNNING" : failed ? "FAILED" : overdue ? "OVERDUE" : unknown ? (status === "unknown" && !job.lastRun ? "NOT RUN YET" : status === "unknown" ? "STATUS UNKNOWN" : `UNKNOWN · ${job.status}`) : job.status.toUpperCase();
        const tone = !job.enabled || unknown ? "neutral" : running ? "ok" : failed ? "error" : overdue ? "warn" : "neutral";
        return <div key={job.id} className="border-b border-border pb-3 last:border-0"><button type="button" data-dialog-focusable onClick={event => openDetail(scheduledJobDetail(job, [...(data?.limitations ?? []), ...(error ? [`Refresh unavailable (${error}); showing last available data.`] : [])]), event.currentTarget)} className="block w-full text-left hover:bg-foreground/[0.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"><span className="flex flex-wrap items-start justify-between gap-2"><span className="min-w-0 text-sm [overflow-wrap:anywhere]">{job.name}</span><StatusBadge tone={tone} label={label} className="mt-0.5" /></span><span className={`${MONO} mt-1 block text-[10px] text-muted-foreground`}>{job.kind} · {job.nextRun ? `next ${fmtTime(job.nextRun)}` : "next unknown"}</span>{job.lastRun ? <span className={`${MONO} mt-1 block text-[10px] text-muted-foreground`}>Last run {fmtTime(job.lastRun)}</span> : null}<span className="mt-2 block text-xs text-foreground/80">{job.summary}</span></button>{job.reference ? <button type="button" data-dialog-focusable onClick={() => void copy(job.reference!)} className={`${MONO} mt-2 block max-w-full break-all text-left text-[10px] text-muted-foreground underline`}>{copied === job.reference ? "Copied" : copied === "unavailable" ? "Clipboard unavailable" : `${job.referenceType ?? "reference"}: ${job.reference}`}</button> : null}</div>;
      })}</div>
      {data.limitations.length ? <ul className={`${MONO} mt-3 space-y-1 text-[10px] text-muted-foreground`}>{data.limitations.map((x,i)=><li key={i}>{x}</li>)}</ul> : null}
      <Button variant="ghost" size="xs" onClick={()=>setShowPaused(v=>!v)} className={`${MONO} mt-3 text-[10px] text-muted-foreground underline`}>{showPaused?"Collapse paused jobs":"Show paused jobs"}</Button>
    </> : null}
  </PanelShell>;
}

function FinancePanel({ finance, error, refreshing, openDetail }: { finance: FinancePayload | null; error: string | null; refreshing: boolean; openDetail: (detail: AdminDetail, opener: HTMLElement) => void }) {
  finance = financeExtensions(finance);
  const state: ModuleState = error ? "error" : finance ? "ok" : "loading";
  const saxoStatus = finance ? saxoSourceStatus(finance.saxo) : null;
  return (
    <Panel eyebrow="Finance" title="Tracked assets" state={state} error={error} meta={finance ? `report ${fmtTime(finance.generatedAt)}` : "private link"} loadingFields={["Nordea balance and source date", "Saxo statement and source date", "Supported subtotal (partial assets)"]} ready={Boolean(finance)} loading={refreshing && Boolean(finance)}>
      <div className="grid gap-3 sm:grid-cols-2">
        {[{ label: "Nordea", item: finance ? { total: finance.nordea.balance, source: finance.nordea.status, updated: finance.nordea.lastSync } : null }, { label: "Saxo", item: finance ? { total: finance.saxo.total, source: saxoStatus!.title, updated: finance.saxo.asOf } : null }].map(({ label, item }) => <button key={label} type="button" aria-haspopup="dialog" aria-label={`Open ${label} account details`} disabled={!finance} onClick={event => { if (finance) openDetail(financeDetail(finance, error), event.currentTarget); }} className="min-h-[7rem] border border-border px-4 py-4 text-left transition-colors enabled:hover:border-accent enabled:hover:bg-accent/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default"><span className={`block ${MONO} text-[10px] ${TRACK} text-muted-foreground`}>{label}</span>{item ? <><span className="mt-3 block text-lg tabular-nums">{item.total.toLocaleString("en-GB", { style: "currency", currency: finance!.currency })}</span><span className="mt-1 block text-sm">{item.source}</span><span className={`mt-2 block ${MONO} text-[11px] text-muted-foreground`}>Source date: {item.updated ?? "unknown"}</span>{label === "Saxo" && saxoStatus ? <>{finance!.saxo.freshness ? <span className="mt-2 block text-xs text-muted-foreground">Source observation: {saxoStatus.observedAt ?? "unknown"}</span> : null}{saxoStatus.notes.map(note=><span key={note} className="mt-2 block text-xs text-muted-foreground">{note}</span>)}</> : null}</> : <span className="mt-3 block h-7 w-2/3 text-lg tabular-nums" aria-hidden="true">&nbsp;</span>}</button>)}
      </div>
      <p className={`${MONO} mt-4 min-h-5 text-xs text-muted-foreground`}>Supported subtotal (partial assets): {finance ? `${finance.total.toLocaleString("en-GB", { style: "currency", currency: finance.currency })}. This is not net worth.` : <span aria-hidden="true">&nbsp;</span>}</p>
      {finance ? <>
        {finance.estimate ? <div className="mt-4 border border-border px-4 py-3"><p className={`${MONO} text-[10px] ${TRACK} text-muted-foreground`}>Estimated known assets · historical assumptions · as of {finance.estimate.asOf}</p><p className="mt-2 text-lg tabular-nums">{finance.estimate.total.toLocaleString("en-GB", { style: "currency", currency: finance.estimate.currency })}</p><p className={`${MONO} mt-1 text-xs text-muted-foreground`}>Includes assumed additional savings of {finance.estimate.additionalSavings.toLocaleString("en-GB", { style: "currency", currency: finance.estimate.currency })}; not net worth.</p><ul className={`${MONO} mt-2 space-y-1 text-[11px] text-muted-foreground`}>{finance.estimate.assumptions.map((x,i)=><li key={i}>{x}</li>)}</ul></div> : null}
        {finance.syncHealth ? <p className={`${MONO} mt-3 text-xs text-muted-foreground`}>Bank sync: {finance.syncHealth.status} · last success {finance.syncHealth.lastSuccess ? fmtTime(finance.syncHealth.lastSuccess) : "unknown"}{finance.syncHealth.lastAttempt && finance.syncHealth.status !== "ok" ? ` · last attempt ${fmtTime(finance.syncHealth.lastAttempt)}` : ""}</p> : null}
        <ul className={`${MONO} mt-3 space-y-1 text-[11px] text-muted-foreground`}>{finance.limitations.map((x,i)=><li key={i}>{x}</li>)}</ul>
      </> : null}
      <a href={ACTUAL_URL} target="_blank" rel="noopener noreferrer" className={`mt-5 inline-flex items-center gap-2 ${MONO} text-xs uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground`}>Open Actual <ArrowUpRight size={14} /></a>
    </Panel>
  );
}

export default function AdminDashboard() {
  const [phase, setPhase] = useState<Phase>("boot");
  const [session, setSession] = useState<SessionShape>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signInError, setSignInError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingFinance, setSyncingFinance] = useState(false);
  const [clock, setClock] = useState("");
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<AdminDetail | "weather" | null>(null);
  const [detailOpener, setDetailOpener] = useState<HTMLElement | null>(null);
  const openDetail = useCallback((detail: AdminDetail, opener: HTMLElement) => { setDetailOpener(opener); setSelectedDetail(detail); }, []);
  const closeDetail = useCallback(() => setSelectedDetail(null), []);
  const hydrated = useRef(false);
  // Stable outside-pane anchor the sidepane keyboard handler can focus on
  // Escape when the pre-entry control is gone.
  const sidebarEscapeRef = useRef<HTMLDivElement>(null);
  const requests = useRef(createRequestCoordinator());
  const financeSync = useRef<AbortController | null>(null);
  const operatorId = useRef<string | null>(null);
  const financeReadGeneration = useRef(0);
  const readOnlyBusy = useRef<number | null>(null);
  // Tracks the latest manual-refresh generation so its spinner is cleared
  // exactly once, even when a same-user token rotation supersedes the
  // in-flight refresh and hands readOnlyBusy to the auto-read path.
  const refreshingId = useRef<number | null>(null);
  const loadAllRef = useRef<((request?: { id: number; signal: AbortSignal }) => Promise<boolean>) | null>(null);

  const [weather, setWeather] = useState<WeatherPayload | null>(null);
  const [stocks, setStocks] = useState<StockPayload | null>(null);
  const [github, setGithub] = useState<GithubPayload | null>(null);
  const [radar, setRadar] = useState<RadarPayload | null>(null);
  const [weatherRefreshError, setWeatherRefreshError] = useState<string | null>(null);
  const [stocksRefreshError, setStocksRefreshError] = useState<string | null>(null);
  const [githubRefreshError, setGithubRefreshError] = useState<string | null>(null);
  const [radarRefreshError, setRadarRefreshError] = useState<string | null>(null);
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [finance, setFinance] = useState<FinancePayload | null>(null);
  const [financeError, setFinanceError] = useState<string | null>(null);
  const [financeRefreshError, setFinanceRefreshError] = useState<string | null>(null);
  const [cron, setCron] = useState<CronPayload | null>(null);
  const [cronError, setCronError] = useState<string | null>(null);
  // PARCEL-HOME-01: the optional private Home position, delivered through the
  // authenticated /api/admin/map no-store read. Unset stays null: the map then
  // opens on the full world frame and no home dot is drawn.
  const [mapHome, setMapHome] = useState<{ lat: number; lon: number } | null>(null);
  // The URL hash is the source of truth for the active tab; state only
  // caches the read so server and first client render agree (both empty).
  const [hash, setHash] = useState("");

  // Read location in an effect only; tolerate harnesses without window.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const read = () => setHash(window.location?.hash ?? "");
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const activeTab = tabForHash(hash);

  // Once the owning tab is visible, scroll an #admin-* target into view.
  // Depends on the hash and on whether the signed-in view is showing.
  useEffect(() => {
    if (phase !== "auth" || typeof document === "undefined") return;
    if (!/^#admin-/.test(hash)) return;
    const target = document.getElementById(hash.slice(1));
    if (!target || target.closest("[hidden]")) return;
    target.scrollIntoView({ block: "start" });
  }, [hash, phase]);

  const hasSession = Boolean(session);

  const api = useCallback(
    async (path: string, signal: AbortSignal): Promise<any | null> => {
      if (!session) return null;
      try {
        // The GitHub client timeout must stay strictly longer than the server
        // collector deadline so the server finishes collecting first.
        const githubOptions = path === "/api/admin/github" ? { attempts: 1, timeoutMs: GITHUB_CLIENT_TIMEOUT_MS } : undefined;
        const result = await fetchJsonWithRetry(path, { signal, headers: { Authorization: `Bearer ${session.access_token}` } }, path === "/api/admin/weather" ? { attempts: 1 } : githubOptions);
        const body = result.body as { status?: unknown } | null;
        // Keep GitHub error metadata separate from the retained successful payload.
        if (path === "/api/admin/github") {
          // Browser-to-own-route diagnostic: classify the transport failure as
          // HTTP status, timeout or network. The payload carries status:error so
          // retainSuccessfulPayload keeps the last good data while the panel shows
          // a safe, secret-free category message.
          if (!result.response.ok) return githubFailure("http");
          if (body?.status === "error") return result.body;
          return result.response.ok && body?.status === "ok" ? result.body : null;
        }
        if (path === "/api/admin/weather") {
          if (!result.response.ok) return weatherFailure([401,403].includes(result.response.status) ? "access-denied" : "request-http");
          if (body?.status !== "ok") return weatherFailure(body?.status === "error" ? (result.body as WeatherPayload).category : "provider-shape");
        }
        return result.response.ok && body?.status === "ok" ? result.body : null;
      } catch (error) {
        if (path === "/api/admin/github") return githubFailure(error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network");
        if (path === "/api/admin/weather") return weatherFailure(error instanceof Error && error.name === "TimeoutError" ? "request-timeout" : error instanceof SyntaxError ? "provider-shape" : "transport");
        return null;
      }
    },
    [session],
  );

  const loadAll = useCallback(async (request = requests.current.begin()) => {
    const { id, signal } = request;
    const sb = browserSupabase();
    const privateReads = (async () => {
    if (session?.access_token) {
      const headers = { Authorization: `Bearer ${session.access_token}` };
      const cronRequest = fetchJsonWithRetry(CRON_ENDPOINT, { cache: "no-store", headers, signal }).then(({ response, body }) => { if (!requests.current.isCurrent(id)) return; if (!response.ok) throw new Error(`HTTP ${response.status}`); const value = body as CronPayload; if (!value || typeof value.generatedAt !== "string" || !Array.isArray(value.jobs) || !Array.isArray(value.limitations) || !value.limitations.every(x => typeof x === "string") || !value.jobs.every(job => job && typeof job.id === "string" && typeof job.name === "string" && typeof job.status === "string" && typeof job.enabled === "boolean" && ["maintenance", "information"].includes(job.kind) && typeof job.summary === "string" && [job.lastRun, job.nextRun, job.reference, job.details].every(x => x === null || typeof x === "string") && [null, "session", "run", "job"].includes(job.referenceType))) throw new Error("Unexpected cron status format"); setCron(value); setCronError(null); }).catch(error => { if (requests.current.isCurrent(id)) setCronError(cronFailure(error)); });
      const financeGeneration = ++financeReadGeneration.current;
      const financeRequest = fetchFinanceReport(session.access_token, signal).then(report => { if (requests.current.isCurrent(id) && financeReadGeneration.current === financeGeneration) { setFinance(report); setFinanceError(null); } }).catch(error => { if (requests.current.isCurrent(id) && financeReadGeneration.current === financeGeneration) setFinanceError(financeFailure(error)); });
      await Promise.all([cronRequest, financeRequest]);
    }
    })();
    // Apply each result as soon as it arrives, guarded by isCurrent.
    const applyReports = startReportsRead(sb, requests.current, id, reports, setReports, setReportsError);
    const applyWeather = api("/api/admin/weather", signal).then(applyCurrentResult(requests.current, id, (w: any) => {
      setWeather(previous => retainSuccessfulPayload(previous, w)); setWeatherRefreshError(weatherRefreshErrorFor(w));
    }));
    const applyStocks = api("/api/admin/stocks", signal).then(applyCurrentResult(requests.current, id, (s: any) => {
      setStocks(previous => retainSuccessfulPayload(previous, s)); setStocksRefreshError(payloadRefreshError(s));
    }));
    const applyGithub = api("/api/admin/github", signal).then(applyCurrentResult(requests.current, id, (g: any) => {
      setGithub(previous => retainSuccessfulPayload(previous, g)); setGithubRefreshError(githubRefreshErrorFor(g));
    }));
    const applyRadar = api("/api/admin/radar", signal).then(applyCurrentResult(requests.current, id, (r: any) => {
      setRadar(previous => retainSuccessfulPayload(previous, r)); setRadarRefreshError(payloadRefreshError(r));
    }));
    // PARCEL-HOME-01: the optional Home position is read through the same
    // authenticated route helper, so it is fetched with the operator's Bearer
    // token and never cached. The route envelope is
    // { status: "ok", home: { lat, lon } | null }; failure or unset keeps the
    // default world view. An unchanged payload must not re-trigger the
    // component's late-arrival recentre, so compare before setting.
    const applyMap = api("/api/admin/map", signal).then(applyCurrentResult(requests.current, id, (m: any) => {
      const raw = m && typeof m === "object" && m.home !== undefined ? m.home : null;
      const home = raw && typeof raw === "object" && Number.isFinite(raw.lat) && Number.isFinite(raw.lon) && raw.lat >= -90 && raw.lat <= 90 && raw.lon >= -180 && raw.lon <= 180 ? { lat: raw.lat, lon: raw.lon } : null;
      setMapHome(previous => (previous?.lat === home?.lat && previous?.lon === home?.lon ? previous : home));
    }));
    // A rejection in one source must not leave an unhandled rejection from
    // another: allSettled waits for every source while keeping each result.
    await Promise.allSettled([applyWeather, applyStocks, applyGithub, applyRadar, applyReports, applyMap]);
    await privateReads;
    return requests.current.isCurrent(id);
  }, [api, session?.access_token, reports]);
  loadAllRef.current = loadAll;

  // Session lifecycle.
  useEffect(() => {
    const sb = browserSupabase();
    if (!sb) {
      setPhase("cfg");
      return;
    }
    let mounted = true;
    const adoptOperator = (id: string | null) => {
      if (operatorId.current === id) return;
      operatorId.current = id;
      requests.current.cancel(); financeSync.current?.abort(); financeSync.current = null;
      hydrated.current = false; refreshingId.current = null; setRefreshing(false); setSyncingFinance(false);
      setFinance(null); setFinanceError(null); setFinanceRefreshError(null);
      setCron(null); setCronError(null); setReports(null); setReportsError(null); setMapHome(null);
      setWeather(null); setStocks(null); setGithub(null); setRadar(null);
      setWeatherRefreshError(null); setStocksRefreshError(null); setGithubRefreshError(null); setRadarRefreshError(null);
      setSelectedDetail(null); setDetailOpener(null); setLastSync(null);
    };
    sb.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        const s = data.session;
        adoptOperator(s?.user.id ?? null);
        setSession(s ? { access_token: s.access_token, user: { id: s.user.id, email: s.user.email } } : null);
        setPhase(s ? "auth" : "anon");
      })
      .catch(() => mounted && setPhase("cfg"));
    const { data: sub } = sb.auth.onAuthStateChange((_event, s) => {
      if (!mounted) return;
      adoptOperator(s?.user.id ?? null);
      setSession(s ? { access_token: s.access_token, user: { id: s.user.id, email: s.user.email } } : null);
      setPhase(s ? "auth" : "anon");
    });
    return () => {
      mounted = false;
      requests.current.cancel();
      sub.subscription.unsubscribe();
      financeSync.current?.abort();
      financeSync.current = null;
    };
  }, []);

  // Live clock (seconds resolution, control-room cadence).
  useEffect(() => {
    const tick = () => setClock(cphNow(true));
    tick();
    const id = setInterval(tick, 1_000);
    return () => clearInterval(id);
  }, []);

  // Bounded read-only refresh; finance sync remains an explicit operator action.
  useEffect(() => {
    if (!hasSession) return;
    let alive = true;
    const refreshReadOnly = async () => {
      if (readOnlyBusy.current !== null || financeSync.current || document.visibilityState === "hidden") return;
      const request = requests.current.begin();
      readOnlyBusy.current = request.id;
      try { const current = await loadAllRef.current?.(request); if (alive && current) setLastSync(cphNow()); }
      catch { /* loadAll retains last-good values and reports per-source failures. */ }
      finally { if (readOnlyBusy.current === request.id) readOnlyBusy.current = null; }
    };
    hydrated.current = true;
    void refreshReadOnly();
    const interval = window.setInterval(() => void refreshReadOnly(), 60_000);
    const recover = () => { if (document.visibilityState === "visible") void refreshReadOnly(); };
    window.addEventListener("focus", recover);
    document.addEventListener("visibilitychange", recover);
    return () => {
      alive = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", recover);
      document.removeEventListener("visibilitychange", recover);
      requests.current.cancel();
      readOnlyBusy.current = null;
    };
  }, [hasSession, session?.access_token]);

  const refresh = async () => {
    if (refreshing || financeSync.current || readOnlyBusy.current !== null) return;
    const { id, signal } = requests.current.begin();
    readOnlyBusy.current = id;
    refreshingId.current = id;
    setRefreshing(true);
    // The operator's explicit read includes Fleet. The fleet panel owns its
    // single-flight, timeout and token cancellation; this trigger bypasses its
    // automatic hidden guard so an explicit Refresh never leaves it on Checking.
    window.dispatchEvent(new Event("admin-fleet-refresh"));
    try {
      const current = await loadAll({ id, signal });
      if (current) setLastSync(cphNow());
    } finally {
      // Clear the spinner only for the latest manual refresh. A same-user
      // token rotation can hand readOnlyBusy to the auto-read path; the
      // superseded refresh must still clear its own spinner without
      // clearing a newer manual spinner or the newer readOnlyBusy owner.
      if (refreshingId.current === id) { refreshingId.current = null; setRefreshing(false); }
      if (readOnlyBusy.current === id) readOnlyBusy.current = null;
    }
  };

  const syncFinance = async () => {
    if (financeSync.current || !session?.access_token) return;
    const operator = session.user.id;
    const controller = new AbortController();
    financeSync.current = controller;
    financeReadGeneration.current++;
    setSyncingFinance(true);
    try {
      const sb = browserSupabase();
      const current = await sb?.auth.getSession();
      const token = current?.data.session?.user.id === operator ? current.data.session.access_token : null;
      if (!token) throw new Error("HTTP 401");
      const report = await refreshFinance(token, AbortSignal.any([controller.signal, AbortSignal.timeout(245_000)]));
      if (controller.signal.aborted || operatorId.current !== operator) return;
      setFinance(report); setFinanceError(null); setFinanceRefreshError(null);
    } catch (error) { if (!controller.signal.aborted && operatorId.current === operator) setFinanceRefreshError(financeFailure(error)); }
    finally { if (financeSync.current === controller) { financeSync.current = null; setSyncingFinance(false); } }
  };

  const signIn = async () => {
    const sb = browserSupabase();
    if (!sb) return;
    setBusy(true);
    setSignInError(null);
    const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      setSignInError(error.message);
      return;
    }
    if (data.session) {
      setSession({ access_token: data.session.access_token, user: { id: data.session.user.id, email: data.session.user.email } });
      setPhase("auth");
    }
  };

  const resetPassword = async () => {
    const sb = browserSupabase();
    if (!sb || !email.trim()) return;
    setBusy(true);
    setSignInError(null);
    const { error } = await sb.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: window.location.origin + "/admin",
    });
    setBusy(false);
    setSignInError(error ? error.message : "Reset link sent. Check your inbox.");
  };

  const signOut = async () => {
    requests.current.cancel();
    financeSync.current?.abort();
    hydrated.current = false; refreshingId.current = null;
    setRefreshing(false);
    const sb = browserSupabase();
    await sb?.auth.signOut();
  };

  if (phase === "boot") {
    return (
      <div className="mx-auto w-full max-w-6xl px-6 pb-24 pt-32 sm:pt-40">
        <p className={`${MONO} text-xs ${TRACK} text-muted-foreground`}>Loading</p>
      </div>
    );
  }

  if (phase === "cfg") {
    return (
      <div className="mx-auto w-full max-w-6xl px-6 pb-24 pt-32 sm:pt-40">
        <p className={`${MONO} text-xs ${TRACK} text-muted-foreground`}>Admin module not configured (Supabase env missing).</p>
      </div>
    );
  }

  if (phase === "anon") {
    return (
      <div className="mx-auto w-full max-w-sm px-6 pb-24 pt-32 sm:pt-40">
        <div className="border border-border bg-background/40 px-8 py-8">
          <div className="flex items-center justify-between">
            <p className={`${MONO} text-[11px] ${TRACK} text-muted-foreground`}>Admin access</p>
            <Dot state="error" />
          </div>
          <h1 className="mt-3 text-2xl font-medium tracking-tight">Sign in</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            The overnight control panel: radar, watchlist, weather, GitHub and what ran while you slept.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              signIn();
            }}
            className="mt-8 space-y-4"
          >
            <input
              type="email"
              required
              aria-label="Email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              className="w-full border border-border bg-transparent px-4 py-3 text-sm outline-none placeholder:text-muted-foreground focus:border-border-strong"
            />
            <input
              type="password"
              required
              aria-label="Password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="w-full border border-border bg-transparent px-4 py-3 text-sm outline-none placeholder:text-muted-foreground focus:border-border-strong"
            />
            <button
              type="submit"
              disabled={busy}
              className={`w-full border border-foreground bg-foreground text-background py-3 ${MONO} text-xs uppercase tracking-[0.18em] transition-opacity disabled:opacity-50`}
            >
              {busy ? "Signing in" : "Sign in"}
            </button>
            {signInError ? <p className="text-xs text-rose-400/90">{signInError}</p> : null}
            <button
              type="button"
              disabled={busy}
              onClick={resetPassword}
              className={`w-full border border-border py-3 ${MONO} text-xs uppercase tracking-[0.18em] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50`}
            >
              Forgot password
            </button>
          </form>
        </div>
        <p className={`${MONO} mt-4 text-[10px] uppercase tracking-[0.14em] text-muted-foreground/50`}>
          Restricted. Sessions are stored locally; row-level security enforces access.
        </p>
      </div>
    );
  }

  // Authed view.
  // Packages and calendar have panels of their own, so Overnight shows neither.
  const reportKinds: { kind: string; label: string }[] = [
    { kind: "tasks", label: "Tasks done overnight" },
    { kind: "vault", label: "Vault maintenance" },
    { kind: "research", label: "Research and drafts" },
    { kind: "news", label: "News" },
    { kind: "weather", label: "Weather" },
    { kind: "stocks", label: "Stocks at close" },
  ];
  const { latestNight, tonight } = overnightReports(reports);
  // One night only: counting tonight while listing every loaded night would
  // disagree with itself.
  const reportsByKind = new Map<string, AdminReport[]>();
  for (const r of tonight) {
    reportsByKind.set(r.kind, [...(reportsByKind.get(r.kind) ?? []), r]);
  }
  const packages = latestPackages(reports);
  const packagesStalled = packages ? packagesStale(packages.generatedAt) : false;
  // Entries the newest row's parcels list carried that were not readable
  // parcels. A non-zero count means the list was not empty, so the board
  // must not claim there are no parcels.
  const packagesDropped = packages?.droppedParcels ?? 0;
  // Reports have loaded when reports is a non-null array. No packages row
  // after that is an ordinary empty state, not a fault and not a spinner.
  const reportsLoaded = Array.isArray(reports);
  const packagesSources = packages
    ? Object.entries(packages.sources).filter(([, state]) => state !== "ok").map(([name]) => name)
    : [];
  // A source the scan could not reach is a fault, so the board must not read
  // healthy while the panel says the data is missing.
  const packagesSourceFault = packagesSources.length > 0;
  const ps: ModuleState = reportsError
    ? "error"
    : packagesStalled || packagesSourceFault ? "error"
      : packages || reportsLoaded ? "ok"
        : "loading";
  // Board wording: the value keeps the counts and zero parts are left out;
  // staleness and source faults belong to the sub-label.
  const packagesReady = packages ? packages.parcels.filter(p => p.status === "ready").length : 0;
  // "On the way" counts only in_transit parcels; an announced parcel is one
  // the carrier does not have yet, so it never rides in the on-the-way count.
  const packagesOnTheWay = packages ? packages.parcels.filter(p => p.status === "in_transit").length : 0;
  const packagesAnnounced = packages ? packages.parcels.filter(p => p.status === "announced").length : 0;
  const packagesCell = packages
    ? packages.parcels.length === 0 && packagesDropped > 0
      ? packagesDropText(packagesDropped)!
      : packagesBoardValue({ ready: packagesReady, onTheWay: packagesOnTheWay, announced: packagesAnnounced })
    : reportsError ? "overnight reports unavailable"
      : packagesStalled ? "data older than expected"
        : packagesSourceFault ? "source unavailable"
          : "not reported yet";
  const calendar = todaysCalendar(reports, cphIsoDate());
  // The calendar fetch time is the row's own validated created_at; a row
  // that only carries details.generatedAt proves nothing about when it was
  // fetched, and the value is named rather than invented.
  const calendarFetchedAt = calendarFetchTime(calendar);
  const cs: ModuleState = reportsError ? "error" : calendar || reportsLoaded ? "ok" : "loading";

  const expiredWeather = Boolean(weather) && weatherExpired(weather);
  const ws = weatherRefreshError || expiredWeather ? "error" : statusState(weather);
  const ss = stocksRefreshError ? "error" : statusState(stocks);
  const gs = githubRefreshError || (github && github.coverage !== "complete") ? "error" : statusState(github);
  const staleRadar = radar?.generated ? radarEditionStale(radar.generated) : Boolean(radar);
  const radarWarning = radarRefreshError ?? (staleRadar ? "Daily edition is older than expected" : radar?.message);
  const rs = radarWarning ? "error" : statusState(radar);
  const os: ModuleState = reportsError ? "error" : reports === null ? "loading" : "ok";

  const stocksList = stocks?.stocks ?? [];
  const topMover = stocksList.length
    ? stocksList.reduce((a, b) => (Math.abs(b.changePct) >= Math.abs(a.changePct) ? b : a))
    : null;
  const { failed: failedCron, unknown: unknownCron } = cronHealth(cron?.jobs);

  const cells: BoardCell[] = [
    { code: "Finance", href: "#admin-finance", state: financeError || financeRefreshError ? "error" : finance ? "ok" : "loading", value: finance ? finance.total.toLocaleString("en-GB", { style: "currency", currency: finance.currency, maximumFractionDigits: 0 }) : financeError ? "unavailable" : "syncing", sub: "partial assets, not net worth" },
    { code: "Cron", href: "#admin-cron", state: cronCellState(cronError, failedCron, unknownCron, Boolean(cron)), value: cron ? cronCellText(failedCron, unknownCron) : cronError ? "unavailable" : "syncing", sub: cron ? `source ${fmtTime(cron.generatedAt)}` : "scheduler status" },
    {
      code: "Radar", href: "#admin-radar",
      state: rs,
      value: radar ? `${radar.items.length} items` : rs === "error" ? "feed fault" : "syncing",
      sub: staleRadar ? "stale edition · daily" : "llm-radar, daily",
    },
    {
      code: "Market", href: "#admin-market",
      state: ss,
      value:
        topMover
          ? `${topMover.symbol} ${topMover.changePct >= 0 ? "▲" : "▼"} ${Math.abs(topMover.changePct).toFixed(1)}%`
          : ss === "error"
            ? "quote fault"
            : stocks ? "no quotes" : "syncing",
      sub: stocksList.length ? `${stocksList.length} names tracked` : "names tracked",
    },
    {
      code: "Weather", href: "#admin-env",
      state: ws,
      value:
        weather?.current ? `${weather.current.temp.toFixed(0)}°C ${weather.current.desc}` : ws === "error" ? "wx fault" : "syncing",
      sub: weather?.current ? `wind ${weather.current.wind.toFixed(0)} km/h · CPH` : "copenhagen",
    },
    {
      code: "GitHub", href: "#admin-github",
      state: gs,
      value:
        github?.status === "ok" ? `${github!.coverage === "complete" ? "" : "at least "}${github!.openPulls.length} PRs for lucasfth` : gs === "error" ? "GitHub unavailable" : "syncing",
      sub: "github, current open PRs",
    },
    {
      code: "Calendar", href: "#admin-calendar",
      state: cs,
      value: reportsError ? "overnight reports unavailable" : calendar ? calendarCellLabel(calendar) : "not reported yet",
      sub: "calendar, today",
    },
    {
      code: "Packages", href: "#admin-packages",
      // A missing row is a ready state; staleness, a failed read or an
      // unavailable source faults.
      state: ps,
      value: packagesCell,
      sub: packagesBoardSub({ stale: packagesStalled, sources: packagesSources }),
    },
    {
      code: "Overnight", href: "#admin-overnight",
      state: os,
      value: reports === null ? (reportsError ? "unavailable" : "syncing") : reportCountText(tonight.length),
      sub: reports !== null && latestNight ? `night of ${nightLabel(latestNight)}` : "",
    },
  ];
  // Per-tab fault aggregation from the same cell array rendered by Board.
  const tabFaultsMap = tabFaults(cells);
  const tabLines: Record<string, string> = {
    today: cells.find(c => c.code === "Weather")?.value ?? "",
    money: cells.find(c => c.code === "Finance")?.value ?? "",
    work: cells.find(c => c.code === "GitHub")?.value ?? "",
    radar: cells.find(c => c.code === "Radar")?.value ?? "",
    system: cells.find(c => c.code === "Cron")?.value ?? "",
  };

  return (
    <div className="admin-dashboard mx-auto w-full max-w-[1600px] px-4 pb-24 pt-32 sm:px-6 sm:pt-40">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-6 border-b border-border pb-6">
        <div>
          <p className={`${MONO} text-[11px] ${TRACK} text-muted-foreground`}>Admin</p>
          <h1 className="mt-2 text-3xl font-medium tracking-tight">Personal dashboard</h1>
          <p className={`${MONO} mt-2 text-xs uppercase tracking-[0.14em] text-muted-foreground/70`}>
            {cphDate()} · Copenhagen
          </p>
        </div>
        <div className="flex flex-col items-start gap-3 sm:items-end">
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <a href="/stats" className="admin-toolbar-button">Analytics <ArrowUpRight size={14} /></a>
            </Button>
            <Button asChild variant="outline">
              <button
                onClick={refresh}
                disabled={refreshing}
                data-primary
                className="admin-toolbar-button"
              >
                <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /> Refresh
              </button>
            </Button>
            <Button asChild variant="outline">
              <button onClick={signOut} className="admin-toolbar-button">
                <LogOut size={14} /> Sign out
              </button>
            </Button>
          </div>
          <p className={`${MONO} text-xs tabular-nums text-muted-foreground`}>
            {clock}
            <span className="ml-3 text-muted-foreground/60">SYNC {lastSync ?? "--:--:--"}</span>
          </p>
        </div>
      </div>

      <div className="admin-shell">
      <AdminTabs active={activeTab} lines={tabLines} faults={tabFaultsMap} escapeTargetRef={sidebarEscapeRef} />
      <div className="admin-content" ref={sidebarEscapeRef} tabIndex={-1} data-sidebar-escape-target="">
      <div hidden={activeTab !== "money"}>
      <AdminFinanceWorkspace finance={finance} overview={<><FinancePanel finance={finance} error={financeRefreshError ?? financeError} refreshing={refreshing} openDetail={openDetail} /><div className="mt-3 flex flex-wrap items-center gap-4"><Button asChild variant="outline"><button type="button" disabled={syncingFinance} onClick={() => void syncFinance()} className="admin-toolbar-button">{syncingFinance ? "Syncing accounts\u2026" : "Sync accounts"}</button></Button><p className="text-xs text-muted-foreground">Refresh reads saved sources. Sync accounts runs the existing bank/broker pipeline; it can take four minutes.</p></div></>} />
      </div>
      <div hidden={activeTab !== "today"}>
      <details open className="admin-panel mb-5 p-4"><summary className="mb-3 cursor-pointer text-sm font-medium">Source health and section shortcuts</summary><Board cells={cells} /><p className="mt-3 text-xs text-muted-foreground">Unavailable or partial sources retain their last successful data. Sync is the last read attempt, not proof every source succeeded.</p></details>
      </div>
      <div className="admin-columns" data-tab={activeTab}>
        <div className="admin-main" hidden={!(["today", "work", "radar"] as string[]).includes(activeTab)}>
          <div hidden={activeTab !== "work"}>
          {session?.access_token ? <AdminFleetPanel key={session.user.id} token={session.access_token} /> : null}
          </div>
        <div hidden={activeTab !== "work"}>
        <Panel
          eyebrow="GitHub"
          loadingFields={["Loading personal repositories","Waiting for pull requests and coverage"]}
          title="Repositories and activity"
          state={gs}
          error={githubRefreshError ?? (github?.status === "error" ? github.message : undefined)}
          meta={github ? `${github.coverage === "complete" ? "" : "at least "}${github.openPulls.length} PRs for lucasfth${(github as GithubPayload & { observedAt?: string }).observedAt ? ` · observed ${new Date((github as GithubPayload & { observedAt?: string }).observedAt!).toLocaleString("en-GB", { timeZone: "Europe/Copenhagen", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} (${Math.max(0, Math.floor((Date.now() - Date.parse((github as GithubPayload & { observedAt?: string }).observedAt!)) / 60_000))}m ago)` : " · observation time unavailable"}` : "-- PRs"}
          loading={refreshing && Boolean(github)}
          ready={github?.status === "ok"}
        >
          {github && github.status === "ok" ? (
            <AdminGithub payload={github} />
          ) : null}
        </Panel>
        </div>

        <div className="admin-today-stack" hidden={activeTab !== "today"}>
        <Panel
          eyebrow="Calendar"
          loadingFields={["Loading today's calendar","Waiting for the calendar report"]}
          title="Today's events"
          state={cs}
          // A failed refresh keeps the previous rows visible; the warning
          // rides on them instead of replacing them.
          error={reportsError && calendar ? "Calendar refresh is unavailable: the overnight reports could not be read." : undefined}
          meta={calendarFetchedAt
            ? `fetched ${new Date(calendarFetchedAt).toLocaleString("en-GB", { timeZone: "Europe/Copenhagen", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })}`
            : calendar ? "fetch time unavailable" : "--"}
          loading={refreshing && !calendar && !reportsLoaded}
          ready={calendar !== null}
        >
          {calendar ? (
            <div className="space-y-3">
              {calendarTitleText(calendar) ? <p className="text-sm font-medium">{calendarTitleText(calendar)}</p> : null}
              {calendarText(calendar).length > 0 ? (
                <AgendaList lines={calendarText(calendar)} />
              ) : (
                <EmptyState>The calendar report has no readable entries.</EmptyState>
              )}
            </div>
          ) : (
            <EmptyState>No calendar report for today</EmptyState>
          )}
        </Panel>

        <Panel
          eyebrow="Packages"
          loadingFields={["Loading parcels", `Waiting for the scan (${packagesCadence})`]}
          title="Your parcels"
          state={ps}
          error={packagesStalled && packages ? "Package data is older than expected" : reportsError && packages ? "Package tracking is unavailable: the overnight reports could not be read." : reportsError ? "Package tracking could not be read." : undefined}
          meta={
            packages
              ? packagesMetaText(
                  packages,
                  new Date(packages.generatedAt).toLocaleString("en-GB", { timeZone: "Europe/Copenhagen", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }),
                )
              : reportsError ? "--" : `Waiting for the scan (${packagesCadence})`
          }
          loading={refreshing && !packages && !reportsLoaded}
          ready={packages !== null}
          keepChildren
        >
          <AdminPackages key={session?.user.id} report={packages} home={mapHome} />
          {!packages && ps === "ok" && <EmptyState>Package tracking has not reported yet.</EmptyState>}
        </Panel>

        </div>
        <div hidden={activeTab !== "radar"}>
        <Panel
          eyebrow="Radar"
          loadingFields={["Loading daily signal titles","Waiting for source and update time"]}
          title="Signal feed"
          state={rs}
          error={radarWarning}
          meta={radar?.generated ? `updated ${new Date(radar.generated).toLocaleString("en-GB", { timeZone: "Europe/Copenhagen", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} Copenhagen time` : "compiled daily"}
          loading={refreshing && Boolean(radar)}
          ready={Boolean(radar)}
        >
          {radar?.status === "ok" && !radar.items.length ? <EmptyState>No signals in the latest feed.</EmptyState> : null}
          <ul>
            {(radar && radar.status === "ok" ? radar.items : []).map((item, i) => (
              <li key={item.url} className="border-b border-border last:border-b-0">
                <ListRow
                  index={i + 1}
                  title={<AdminField text={item.title} />}
                  source={item.source}
                  tag={item.tag}
                  href={item.url}
                />
              </li>
            ))}
          </ul>
          <a
            href="/radar"
            className={`mt-6 inline-flex items-center gap-2 ${MONO} text-xs uppercase tracking-[0.18em] text-muted-foreground transition-colors hover:text-foreground`}
          >
            Open the full radar <ArrowUpRight size={14} />
          </a>
        </Panel>
        </div>
        </div>
        <div className="admin-context" hidden={!(["today", "money"] as string[]).includes(activeTab)}>
        <div hidden={activeTab !== "money"}>
        <Panel
          eyebrow="Market"
          loadingFields={["Loading watchlist quotes","Waiting for prices and daily changes"]}
          title="Watchlist"
          state={ss}
          error={stocksRefreshError ?? stocks?.message}
          meta={stocks?.asOf ? `as of ${fmtTime(stocks.asOf)}` : "Yahoo Finance"}
          loading={refreshing && Boolean(stocks)}
          ready={Boolean(stocks)}
        >
          <div
            className={`${MONO} mb-2 flex items-baseline justify-between text-[10px] uppercase tracking-[0.18em] text-muted-foreground/50`}
          >
            <span>Symbol</span>
            <span className="flex-1 px-3 text-right">Trend</span>
            <span>Last / Chg</span>
          </div>
          <ul>
            {(stocks && stocks.status === "ok" ? (showAll ? stocks.stocks : stocks.stocks.slice(0, 6)) : []).map((s) => {
              const up = s.changePct >= 0;
              const isTop = topMover?.symbol === s.symbol;
              return (
                <li key={s.symbol} className="border-b border-border last:border-b-0">
                  <button type="button" data-dialog-focusable onClick={event => openDetail(stockDetail(s, stocksRefreshError), event.currentTarget)} className="admin-quote flex w-full flex-wrap items-center gap-2 py-3 text-left hover:bg-foreground/[0.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                    <div className="min-w-0 flex-1"><p className={`${MONO} text-xs uppercase tracking-[0.1em]`}>{s.symbol}{isTop ? <Badge variant="outline" className={`${MONO} ml-2 text-[9px] uppercase tracking-[0.18em] text-muted-foreground/80`}>Top</Badge> : null}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{s.name}</p></div><Sparkline values={s.closes} up={up} />
                    <div className="ml-auto text-right"><span className="text-sm tabular-nums">{s.price.toFixed(2)}<span className={`${MONO} ml-1 text-[11px] text-muted-foreground/70`}>{s.currency}</span></span><span className="ml-2 align-middle">{changeCell(s.changePct)}</span></div>
                  </button>
                </li>
              );
            })}
          </ul>
          {stocks?.status === "ok" && !stocks.stocks.length ? <EmptyState>No watchlist quotes available.</EmptyState> : null}
          {stocks && stocks.stocks.length > 6 ? <Button variant="ghost" size="xs" onClick={() => setShowAll(v => !v)} className={`${MONO} mt-3 text-[10px] text-muted-foreground underline`}>{showAll ? "Show fewer" : `Show all ${stocks.stocks.length} symbols`}</Button> : null}
        </Panel>
        </div>

        <div hidden={activeTab !== "today"}>
        <Panel
          eyebrow="Env"
          loadingFields={["Loading Copenhagen conditions","Waiting for temperature and wind"]}
          title="Copenhagen"
          state={ws}
          error={weatherRefreshError ?? weather?.message}
          meta={weather?.updated ? `${weather.source ?? "Weather"} · model ${fmtTime(weather.updated)}` : "Open-Meteo"}
          loading={refreshing && Boolean(weather)}
          ready={Boolean(weather)}
        >
          {weather && weather.status === "ok" && weather.current ? (
            <>
              {expiredWeather ? <p role="status" className="text-sm text-muted-foreground">Model data over an hour old or timestamp unavailable. Conditions too old for cycling advice; refresh to try again.</p> : null}
              <p className="mb-3 text-xs text-muted-foreground">{weather.freshness ?? "Source freshness unknown"}</p>
              <p className="mb-3 text-xs text-muted-foreground">Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="underline">Open-Meteo</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className="underline">CC BY 4.0</a>)</p>
              <button type="button" data-dialog-focusable onClick={event => { setDetailOpener(event.currentTarget); setSelectedDetail("weather"); }} className="block min-h-[7rem] w-full text-left hover:bg-foreground/[0.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                <p className="text-5xl font-light tabular-nums tracking-tight">{weather.current.temp.toFixed(0)}<span className="ml-1 text-2xl text-muted-foreground">°C</span></p>
                <div className="mt-1 text-sm text-muted-foreground"><AdminField text={weather.current.desc} /></div>{!expiredWeather ? <div className="mt-4 flex flex-wrap gap-2"><Chip label="Bike" on={weather.current.bike} /><Chip label="Waterproof" on={weather.current.waterproof} /></div> : null}
              </button>
            </>
          ) : null}
        </Panel>
        </div>
        </div>
        <div className="admin-schedule" hidden={activeTab !== "system"}>
        <Panel
          eyebrow="Overnight"
          loadingFields={["Loading overnight reports","Waiting for report summaries"]}
          title={latestNight ? `Night of ${nightLabel(latestNight)}` : "No reports yet"}
          state={os}
          error={reportsError}
          meta={reports === null ? null : `${reportCountText(tonight.length)} tonight`}
          ready={reports !== null}
        >
          {tonight.length === 0 ? (
            <EmptyState>Nothing ran yet. Reports land automatically from the overnight jobs.</EmptyState>
          ) : (
            <div className="space-y-5">
              {reportKinds.map(({ kind, label }) => {
                const rows = reportsByKind.get(kind) ?? [];
                if (rows.length === 0) return null;
                return (
                  <div key={kind}>
                    <p className={`${MONO} mb-3 flex items-baseline justify-between text-[11px] ${TRACK} text-muted-foreground`}>
                      <span>{label}</span>
                      <span className="tabular-nums text-muted-foreground/50">{rows.length}</span>
                    </p>
                    {rows.map((r) => {
                      // One shape per row, so a malformed title, summary, line or
                      // created_at can never crash React or print "Invalid Date".
                      const text = overnightReportText(r);
                      return (
                        <details key={r.id} className="border-b border-border py-3 last:border-b-0">
                          <summary className="cursor-pointer text-sm font-medium"><span>{text.title}</span>{text.summary ? <span className="mt-1 block text-sm font-normal text-muted-foreground">{text.summary}</span> : null}</summary>
                          <p className="mt-2 font-mono text-xs text-muted-foreground">{text.reportedAt ? `Reported ${new Date(text.reportedAt).toLocaleString("en-GB", { timeZone: "Europe/Copenhagen" })} · Copenhagen time` : "Report time unavailable"}</p>
                          {text.lines.length > 0 ? (
                            <ul className="mt-2 space-y-1">
                              {text.lines.map((line, idx) => (
                                <li key={idx} className={`${MONO} text-xs leading-relaxed text-muted-foreground/90`}>
                                  {line}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </details>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
        <CronSidebar data={cron} error={cronError} openDetail={openDetail} />
        </div>
      </div>
      </div>
      </div>

      <p
        className={`${MONO} mt-16 border-t border-border pt-6 text-[10px] uppercase tracking-[0.18em] text-muted-foreground/50`}
      >
        Sources: llm-radar · Yahoo Finance · Open-Meteo · github · supabase — read-only refresh every minute while visible; finance sync is manual
      </p>
      {selectedDetail && (selectedDetail !== "weather" || weather) ? <AdminDetailDialog detail={selectedDetail === "weather" ? weatherDetail(weather!, weatherRefreshError) : selectedDetail} opener={detailOpener} onClose={closeDetail} /> : null}
    </div>
  );
}