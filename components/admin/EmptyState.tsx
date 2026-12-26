import * as React from "react";
import { cn } from "@/lib/utils";

type EmptyStateProps = React.ComponentPropsWithoutRef<"p">;

/**
 * Shared plain muted "nothing here" paragraph. Presentation only: no string,
 * role or handler is changed here; callers keep their own text and any
 * role="status".
 */
export function EmptyState({ className, ...props }: EmptyStateProps) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

export default EmptyState;
