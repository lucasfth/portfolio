import generated from "@/lib/generated/native-pages.json";
import { nativeBodyKey } from "@/lib/native-body-key.mjs";

export type NativePart = { html: string } | { language: string; code: string };
type NativeRow = { id: string; html: string };
type NativePages = {
  bodies: { key: string; parts: NativePart[] }[];
  posts: NativeRow[];
  projects: NativeRow[];
  photos: NativeRow[];
  galleries: NativeRow[];
  images: NativeRow[];
};
export type NativeListKind = Exclude<keyof NativePages, "bodies">;

// The tracked file is null; CI stages the artifact the Blood job rendered.
const pages = generated as unknown as NativePages | null;

export function nativeBody(source: string): NativePart[] | undefined {
  if (!pages) return undefined;
  const key = nativeBodyKey(source);
  return pages.bodies.find((body) => body.key === key)?.parts;
}

/** Joined native rows, or undefined unless Blood rendered every requested one. */
export function nativeRows(kind: NativeListKind, ids: string[]): string | undefined {
  if (!pages) return undefined;
  const rows = ids.map((id) => pages[kind].find((row) => row.id === id)?.html);
  return rows.every((html) => html !== undefined) ? rows.join("") : undefined;
}
