"use client";

// Adapted from the free shadcnblocks.com block stats-card1. See
// components/ui/NOTICE.md for provenance and licensing. The original shipped a
// demo revenue figure, a fabricated change percentage and a trend icon; those
// are dropped here because every value on /admin is read from a live source.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface StatsCardProps {
  code: string;
  state: string;
  stateLabel: string;
  value: ReactNode;
  sub: string;
  href: string;
  className?: string;
  // /admin owns these class names: the board cell value and the header row stay
  // styled by the dashboard so the shared block carries no opinion about them.
  headerClassName?: string;
  valueClassName?: string;
}

function StatsCard({ code, state, stateLabel, value, sub, href, className, headerClassName, valueClassName }: StatsCardProps) {
  return (
    <a
      href={href}
      data-state={state}
      className={cn(
        "group flex min-w-0 flex-col justify-between gap-2 bg-card px-3 py-3 text-left hover:bg-muted/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
        className
      )}
    >
      <Card className="gap-2 rounded-[var(--media-radius)] border-0 bg-transparent py-0 shadow-none">
        <CardHeader className="gap-1 px-0">
          <CardTitle className={cn("font-normal", headerClassName)}>
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground/70">{code}</span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className={`inline-block h-1.5 w-1.5 shrink-0 ${state === "ok" ? "bg-emerald-400/90" : state === "error" ? "bg-rose-400/90" : "animate-pulse bg-muted-foreground/40"}`} />
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-foreground">{stateLabel}</span>
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <div className={cn("tabular-nums text-foreground", valueClassName)}>{value}</div>
          <p className="admin-board-sub font-mono mt-1 text-[10px] uppercase tracking-[0.14em] text-muted-foreground/60">{sub}</p>
        </CardContent>
      </Card>
    </a>
  );
}

export default StatsCard;