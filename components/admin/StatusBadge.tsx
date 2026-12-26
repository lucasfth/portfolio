import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type StatusTone = "neutral" | "ok" | "warn" | "error";

const TONES: Record<StatusTone, string> = {
  // Colour is never the only signal: every tone keeps its visible text label.
  neutral: "border-border text-muted-foreground",
  ok: "border-emerald-400/40 text-emerald-400/90",
  warn: "border-amber-400/40 text-amber-400/90",
  error: "border-rose-400/40 text-rose-400/90",
};

/**
 * Shared status badge built on the shadcn badge. The text label is always
 * visible; tone adds colour on top of the words, never instead of them.
 */
export function StatusBadge({ tone = "neutral", label, className }: { tone?: StatusTone; label: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-mono text-[10px] uppercase tracking-[0.14em]", TONES[tone], className)}>
      {label}
    </Badge>
  );
}

export default StatusBadge;
