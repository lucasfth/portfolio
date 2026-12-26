import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

interface DetailHeaderProps {
  backHref: string;
  backLabel: string;
  eyebrow?: string;
  title: string;
  children?: ReactNode;
}

/** Header for one project, post or gallery. Shares PageHero's width and left edge. */
export default function DetailHeader({ backHref, backLabel, eyebrow, title, children }: DetailHeaderProps) {
  return (
    <header className="relative mx-auto w-full max-w-6xl px-6 pt-32 pb-10 sm:pt-40">
      <div className="max-w-3xl">
        <Link
          href={backHref}
          className="group mb-10 inline-flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft size={14} className="transition-transform group-hover:-translate-x-1" />
          {backLabel}
        </Link>
        {eyebrow && (
          <p className="mb-4 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {eyebrow}
          </p>
        )}
        <h1 className="font-heading text-4xl leading-[1.05] tracking-tight sm:text-6xl">{title}</h1>
        {children}
      </div>
    </header>
  );
}
