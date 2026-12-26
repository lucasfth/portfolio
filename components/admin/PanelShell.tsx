import * as React from "react";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type PanelShellProps = {
  /** Landmark the frame renders as. */
  as?: "section" | "aside";
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  /** id placed on the heading element itself. */
  headingId?: string;
  eyebrow: string;
  eyebrowClassName?: string;
  title?: string;
  /** Title size override; the default is the other panels' text-base. */
  titleClassName?: string;
  /** Right-hand meta slot; rendered above the frame's right-hand content. */
  meta?: React.ReactNode;
  /** Meta size override; the default is the other panels' text-[10px]. */
  metaClassName?: string;
  /** Header padding override; the default is admin-panel-header's 16px. */
  headerClassName?: string;
  /** Body padding override; the default is admin-panel-body's 16px. */
  bodyClassName?: string;
  right?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
};

/**
 * One shared admin panel frame (eyebrow, title, right-hand meta, children)
 * built on the shadcn card parts. The id-bearing landmark element stays the
 * section/aside (Card renders a div), and the Card supplies the card surface
 * inside it. The admin-panel, admin-panel-header and admin-panel-body classes
 * are preserved where callers use them today.
 */
export function PanelShell({ as = "section", id, "aria-label": ariaLabel, "aria-labelledby": ariaLabelledBy, headingId, eyebrow, eyebrowClassName, title, titleClassName, meta, metaClassName, headerClassName, bodyClassName, right, children, className }: PanelShellProps) {
  const Tag = as;
  return (
    <Tag id={id} aria-label={ariaLabel} aria-labelledby={ariaLabelledBy} className={cn("admin-panel border border-border bg-card", className)}>
      <Card className="rounded-none border-0 bg-transparent py-0 shadow-none">
        <CardHeader className={cn("admin-panel-header", headerClassName)}>
          <div className="min-w-0">
            <p className={cn("font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground", eyebrowClassName)}>{eyebrow}</p>
            {title ? <h2 id={headingId} className={cn("mt-1 text-base font-medium tracking-tight", titleClassName)}>{title}</h2> : null}
          </div>
          <div className="min-w-0 text-right">
            {meta ? <p className={cn("font-mono text-[10px] text-muted-foreground", metaClassName)}>{meta}</p> : null}
            {right}
          </div>
        </CardHeader>
        <CardContent className={cn("admin-panel-body", bodyClassName)}>{children}</CardContent>
      </Card>
    </Tag>
  );
}

export default PanelShell;
