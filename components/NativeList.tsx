import type { ReactNode } from "react";
import { nativeRows, type NativeListKind } from "@/lib/native-pages";

/** A list container filled with Blood-rendered rows; children are the React fallback. */
export default function NativeList({ kind, ids, className, children }: {
  kind: NativeListKind;
  ids: string[];
  className: string;
  children: ReactNode;
}) {
  const html = nativeRows(kind, ids);
  if (html === undefined) return <div className={className}>{children}</div>;
  return <div className={className} data-renderer="blood" dangerouslySetInnerHTML={{ __html: html }} />;
}
