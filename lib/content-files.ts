import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd(), "public", "content");

export function listMarkdownFiles(dir: string): string[] {
  try {
    return readdirSync(join(root, dir)).filter((file) => /\.md$/i.test(file)).sort();
  } catch {
    return [];
  }
}

export function readMarkdownFile(dir: string, name: string): string | undefined {
  try {
    return readFileSync(join(root, dir, name), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
