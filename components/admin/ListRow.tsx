"use client";

// Adapted from the free shadcnblocks.com block list2. See components/ui/NOTICE.md
// for provenance and licensing. The original rendered a decorative icon tile, a
// heading and a per-item "View project" button from demo data; this keeps the
// row shape only, because /admin list rows are external source links.
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

interface ListRowProps {
  index: number;
  title: ReactNode;
  source: string;
  tag: string;
  href: string;
  className?: string;
}

function ListRow({ index, title, source, tag, href, className }: ListRowProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "group flex items-baseline gap-4 py-3.5 transition-colors duration-300 hover:bg-muted/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
        className
      )}
    >
      <span aria-hidden className="font-mono w-6 shrink-0 text-[11px] tabular-nums text-muted-foreground/50">
        {String(index).padStart(2, "0")}
      </span>
      <div className="min-w-0 flex-1">
        <div className="block text-sm font-medium">{title}</div>
        <div className="font-mono mt-1 block text-[11px] uppercase tracking-[0.14em] text-muted-foreground">{source}</div>
      </div>
      <Badge variant="outline" className="font-mono hidden shrink-0 text-[10px] uppercase tracking-[0.14em] text-muted-foreground/80 sm:inline-block">
        {tag}
      </Badge>
      <ArrowUpRight
        size={15}
        aria-hidden
        className="shrink-0 self-center text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
      />
    </a>
  );
}

export default ListRow;
