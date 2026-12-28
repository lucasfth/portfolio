"use client";
import { useEffect, useState } from "react";
import { sessionFreshness, validateFleet, type FleetSnapshot, type FleetSession } from "../lib/admin/fleet.ts";
import PanelShell from "@/components/admin/PanelShell";
import StatusBadge from "@/components/admin/StatusBadge";
import EmptyState from "@/components/admin/EmptyState";

function timestamp(value: string | null) {
  return value ? new Date(value).toLocaleString("en-GB", { timeZone: "Europe/Copenhagen", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "Not observed";
}
// Exact Hugi activity targets are decorative only; status text uses readable foreground.
// Idle/ended stay neutral: Hugi's idle border is a per-session identity, not a state.
function stateTone(session: FleetSession) {
  return session.state === "error" ? "bg-(--syntax-red)"
    : session.state === "unknown" || session.state === "blocked" ? "bg-amber-400"
    : session.state === "working" ? (session.toolsInFlight ? "bg-(--syntax-peach)" : "bg-accent") : "bg-muted-foreground";
}
function stateText(session: FleetSession) {
  if (session.state === "working") return session.workingSince ? (session.toolsInFlight ? "Running tools" : "Responding") : "Working (legacy observation)";
  return ({ idle: "Idle", error: "Error", ended: "Ended", unknown: "Unknown", blocked: "Blocked", done: "Done (reported)" })[session.state];
}
function SessionRows({ sessions, now }: { sessions: FleetSession[]; now: number }) {
  return <ul className="mt-3 divide-y divide-border">{sessions.map(session => {
    const freshness = sessionFreshness(session, now);
    const qualified = freshness === "stale" || freshness === "clock-skew";
    return <li key={session.sessionId} className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h4 className="break-words text-sm font-medium [overflow-wrap:anywhere]">{session.label}</h4><StatusBadge tone={freshness === "stale" || freshness === "clock-skew" ? "warn" : freshness === "fresh" ? "ok" : "neutral"} label={freshness} className="font-mono text-xs uppercase" /></div>
      <p className="mt-1 font-mono text-xs text-muted-foreground">Pi · {session.sessionId.slice(0, 8)} · <span className="text-foreground"><span aria-hidden="true" className={`mr-1.5 inline-block size-2 rounded-full ${qualified ? "bg-muted-foreground" : stateTone(session)}`} />{qualified ? "Last reported: " : ""}{stateText(session)}</span>{session.state === "working" && session.toolsInFlight ? ` · ${session.toolsInFlight} tool calls in flight at source observation` : null}</p>
      <details className="mt-2"><summary className="cursor-pointer text-xs text-muted-foreground">Observation timestamps</summary>
      <dl className="mt-2 space-y-1 text-xs text-muted-foreground">
        <div><dt className="inline">Working since{qualified ? " (last reported)" : ""}: </dt><dd className="inline">{timestamp(session.workingSince ?? null)}</dd></div>
        <div><dt className="inline">Source observed: </dt><dd className="inline">{timestamp(session.observedAt)}</dd></div>
        <div><dt className="inline">Backend received: </dt><dd className="inline">{timestamp(session.receivedAt)}</dd></div>
        <div><dt className="inline">Latest completed tool reported: </dt><dd className="inline">{timestamp(session.lastToolCompletedAt)}</dd></div>
      </dl>
      </details>
    </li>;
  })}</ul>;
}
export function FleetView({ data, error, now }: { data: FleetSnapshot | null; error: boolean; now: number }) {
  // Header padding, eyebrow, title and meta sizes are the ones this panel has
  // always used; the shared frame defaults are the other panels' geometry.
  return <PanelShell id="admin-fleet" aria-labelledby="fleet-heading" eyebrow="Personal fleet · read only" eyebrowClassName="text-[11px]" title="Hugi / Pi sessions" headingId="fleet-heading" titleClassName="text-sm tracking-normal" meta="30-second polling · Copenhagen time" metaClassName="text-xs" headerClassName="gap-3 px-5 py-3" bodyClassName="space-y-5 p-5">
    {error ? <p role="status" className="text-sm">Fleet source unavailable. {data ? "Showing last received values; freshness continues to age below." : "No fleet observation available."}</p> : null}
      {!data && !error ? <p role="status" className="text-sm text-muted-foreground">Checking fleet source…</p> : null}
      {data ? <>
        <div className="grid gap-3">{data.hosts.map(host => {
          const age = host.lastReceivedAt ? now - Date.parse(host.lastReceivedAt) : null;
          const status = age === null ? "Never seen" : age < -30_000 ? "Clock skew" : age > 120_000 ? "Stale" : "Recent receipt";
          const statusTone = age === null ? "warn" : age < -30_000 ? "error" : age > 120_000 ? "warn" : "ok";
          const active = host.sessions.filter(s => ["working", "blocked", "error", "unknown"].includes(s.state) && sessionFreshness(s, now) === "fresh").sort((a, b) => Number(b.state === "working") - Number(a.state === "working"));
          const stale = host.sessions.filter(s => ["working", "blocked", "error", "unknown"].includes(s.state) && sessionFreshness(s, now) !== "fresh");
          const visibleActive = active.slice(0, 3);
          const remainingActive = active.slice(3);
          const quiet = host.sessions.filter(s => ["idle", "done"].includes(s.state));
          const ended = host.sessions.filter(s => s.state === "ended");
          return <article key={host.id} className="min-w-0 border border-border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-medium">{host.id === "gimle" ? "Gimle" : "Personal MacBook Pro"}</h3><StatusBadge tone={statusTone} label={status} className="font-mono text-xs uppercase" /></div>
            <p className="mt-2 text-xs text-muted-foreground">{active.length} current active / needs attention · {stale.length} stale · {quiet.length} quiet · last receipt {timestamp(host.lastReceivedAt)}</p>
            {!host.sessions.length ? <EmptyState className="mt-3">{host.lastReceivedAt ? "No sessions within retention. The host was previously seen." : "No report received. Setup or host availability is not established."}</EmptyState> : null}
            <SessionRows sessions={visibleActive} now={now} />
            {remainingActive.length ? <details className="mt-3 border-t border-border pt-3"><summary className="cursor-pointer font-mono text-xs text-muted-foreground">More current sessions ({remainingActive.length})</summary><SessionRows sessions={remainingActive} now={now} /></details> : null}
            {stale.length ? <details className="mt-3 border-t border-border pt-3"><summary className="cursor-pointer font-mono text-xs text-muted-foreground">Stale / clock-skew sessions ({stale.length})</summary><SessionRows sessions={stale} now={now} /></details> : null}
            {quiet.length ? <details className="mt-3 border-t border-border pt-3"><summary className="cursor-pointer font-mono text-xs text-muted-foreground">Quiet sessions ({quiet.length})</summary><SessionRows sessions={quiet} now={now} /></details> : null}
            {ended.length ? <details className="mt-3 border-t border-border pt-3"><summary className="cursor-pointer font-mono text-xs text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">Ended sessions ({ended.length})</summary><SessionRows sessions={ended} now={now} /></details> : null}
          </article>;
        })}</div></> : null}
      <details><summary className="cursor-pointer text-xs text-muted-foreground">Reporting provenance, telemetry and retention</summary>
      <p className="mt-3 text-xs text-muted-foreground">Backend read: {data ? timestamp(data.readAt) : "Not observed"}</p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Native Pi reports state and process heartbeats, not task progress or success. A completed tool can have failed. Stale means reports are old, not that work is stalled. Ended means a reporter sent an end marker; abrupt exits may remain stale. Quiet sessions are not inferred complete.</p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Name a session explicitly with /fleet-name. Automatic session names currently contain prompt excerpts and are not exported. Labels are operator-approved; prompts, paths, names and tool content are not collected. Older reporters lack activity detail. Ended rows are retained for 24 hours, other sessions for seven days; at most 64 latest sessions per host.</p>
      </details>
  </PanelShell>;
}
export default function AdminFleetPanel({ token }: { token: string }) {
  const [data, setData] = useState<FleetSnapshot | null>(null);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => {
    let alive = true; let inFlight = false; let controller: AbortController | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    // Attempt ownership: each read captures its generation and the instant its
    // timeout should have fired. A resumed focus supersedes a read only when
    // that deadline has passed without the callback running (the tab was
    // throttled and the timeout is suspended); a healthy in-flight read is left
    // alone so focus and the poll never overlap I/O. The superseded read's late
    // completion and timer cleanup are ignored because its generation is stale.
    let generation = 0; let attemptDeadline = 0;
    const READ_TIMEOUT_MS = 10_000;
    // Same operator: token renewal restarts I/O, not the retained observation/error.
    setNow(Date.now());
    const startAttempt = () => {
      const mine = ++generation;
      inFlight = true;
      attemptDeadline = Date.now() + READ_TIMEOUT_MS;
      // Capture this attempt's controller and timer in locals so its timeout
      // aborts only its own controller. A superseded attempt's timer, if it is
      // still pending, must not reach through the shared variable to abort the
      // successor; the superseded timer is cleared on supersede below.
      const ownController = new AbortController();
      controller = ownController;
      const ownTimeout = setTimeout(() => ownController.abort(), READ_TIMEOUT_MS);
      timeout = ownTimeout;
      // A stalled body read can ignore the abort signal, so race it against
      // the signal to guarantee the read settles and the attempt is released.
      const aborted = new Promise<never>((_, reject) => {
        const onAbort = () => reject(ownController.signal.reason ?? new DOMException("Aborted", "AbortError"));
        if (ownController.signal.aborted) onAbort();
        else ownController.signal.addEventListener("abort", onAbort, { once: true });
      });
      void (async () => {
        try {
          const response = await Promise.race([
            fetch("/api/admin/fleet", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: ownController.signal }),
            aborted,
          ]);
          if (!response.ok) throw new Error("Unavailable");
          const text = await Promise.race([response.text(), aborted]);
          if (text.length > 256 * 1024) throw new Error("Unavailable");
          const next = validateFleet(JSON.parse(text));
          // Only the owning generation may publish; a superseded read cannot
          // clobber the successor's observation or error.
          if (alive && mine === generation) { setData(next); setError(false); }
        } catch {
          if (alive && mine === generation) setError(true);
        } finally {
          // Release the attempt's timer and the in-flight guard only while this
          // generation still owns them; a superseded read leaves them to its successor.
          if (mine === generation) { clearTimeout(ownTimeout); inFlight = false; }
        }
      })();
    };
    const load = (force = false, ignoreHidden = false) => {
      if (!alive) return;
      // Automatic reads (bootstrap, poll, focus recovery) skip a hidden tab;
      // the dashboard's manual Refresh passes ignoreHidden because an explicit
      // operator read must include Fleet even while the tab is hidden.
      if (!ignoreHidden && document.visibilityState === "hidden") return;
      // A healthy in-flight read is never duplicated. A resumed focus forces a
      // new read only when the in-flight read is stale: its timeout deadline has
      // passed but the suspended callback has not aborted it, which would
      // otherwise leave the panel on "Checking" until the delayed timeout runs.
      if (inFlight && !force) return;
      if (inFlight && force && Date.now() < attemptDeadline) return;
      // Superseding: abort the stale read and clear its pending timer so the
      // stale timeout cannot later fire and abort the successor's controller.
      if (force) { controller?.abort(); clearTimeout(timeout); }
      startAttempt();
    };
    const recover = () => { setNow(Date.now()); load(true); };
    // The dashboard dispatches this when the operator presses Refresh: the
    // explicit read bypasses the automatic hidden guard but keeps the same
    // single-flight, supersede and timeout ownership as every other path.
    const manualRefresh = () => { setNow(Date.now()); load(true, true); };
    load(); const poll = setInterval(() => load(), 30_000); const tick = setInterval(() => setNow(Date.now()), 1_000);
    window.addEventListener("focus", recover);
    document.addEventListener("visibilitychange", recover);
    window.addEventListener("admin-fleet-refresh", manualRefresh);
    return () => {
      alive = false; controller?.abort(); clearTimeout(timeout); clearInterval(poll); clearInterval(tick);
      window.removeEventListener("focus", recover);
      document.removeEventListener("visibilitychange", recover);
      window.removeEventListener("admin-fleet-refresh", manualRefresh);
    };
  }, [token]);
  return <FleetView data={data} error={error} now={now} />;
}
