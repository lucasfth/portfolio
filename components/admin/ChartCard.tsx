import type { ReactNode } from "react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";

// Adapted from the free shadcnblocks.com block chart-card1. See components/ui/NOTICE.md
// for provenance and licensing. The original used recharts with demo data; this
// adapts the card layout (title, description, headline value, children, footer)
// for live admin charts without adding recharts as a dependency.

interface ChartCardProps {
  title?: string;
  description?: string;
  headline?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

export default function ChartCard({ title, description, headline, children, footer, className }: ChartCardProps) {
  const hasHeader = title || description || headline;
  return (
    <Card className={className}>
      {hasHeader ? (
        <CardHeader>
          {title ? <CardTitle>{title}</CardTitle> : null}
          {description ? <CardDescription>{description}</CardDescription> : null}
          {headline ? <p className="text-2xl font-semibold tabular-nums">{headline}</p> : null}
        </CardHeader>
      ) : null}
      <CardContent className="space-y-4">{children}</CardContent>
      {footer ? <CardFooter>{footer}</CardFooter> : null}
    </Card>
  );
}
