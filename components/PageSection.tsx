import type { ComponentProps } from "react";

/** Shares PageHero's width and left edge. Prose keeps a readable measure; `wide` fills the page. */
export default function PageSection({
  wide = false,
  className = "",
  children,
  ...props
}: ComponentProps<"section"> & { wide?: boolean }) {
  return (
    <section className={`mx-auto w-full max-w-6xl px-6 ${className}`} {...props}>
      {wide ? children : <div className="max-w-3xl">{children}</div>}
    </section>
  );
}
