/**
 * Blood-powered site generator for Field Notes public pages.
 *
 * Extracts structured records from the existing content loaders (lib/content.ts),
 * writes them as JSON to a Blood workspace, runs the Blood compiler once to generate
 * all pages (home, /blog, /projects, /aperture, /about, and detail pages), and writes
 * output to blood/dist/.
 *
 * This is a build-time adapter only — no runtime JS/Node templating server.
 * The Blood program does HTML assembly, escaping, and markdown rendering.
 */
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  cpSync,
  rmSync,
  mkdirSync,
  existsSync,
  readdirSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

function main() {
  const bloodBin = process.env.BLOOD_BIN;
  const bloodSrc = process.env.BLOOD_SRC;

  if (!bloodBin) {
    console.error("BLOOD_BIN must point at the blood binary");
    process.exit(2);
  }
  if (!bloodSrc) {
    console.error("BLOOD_SRC must point at the Blood source checkout");
    process.exit(2);
  }

  // Extract records using tsx
  console.error("Extracting records from content loaders...");
  execFileSync("npx", ["tsx", join(__dirname, "extract-records.mjs")], {
    cwd: repoRoot,
    stdio: "inherit",
  });

  // Create a temporary Blood workspace.
  const workdir = mkdtempSync(join(tmpdir(), "blood-site-"));

  try {
    // Copy std, pkg/md, pkg/ansi from BLOOD_SRC.
    cpSync(join(bloodSrc, "std"), join(workdir, "std"), { recursive: true });
    const pkgRoot = join(workdir, "pkg");
    cpSync(join(bloodSrc, "pkg", "ansi"), join(pkgRoot, "ansi"), { recursive: true });
    cpSync(join(bloodSrc, "pkg", "md"), join(pkgRoot, "md"), { recursive: true });

    // Write workspace config.
    writeFileSync(
      join(workdir, "workspace.blood"),
      `Workspace {\n    members: ["std", "pkg/**", "apps/*"]\n}\n`,
      "utf8"
    );

    // Create the app package.
    const appDir = join(workdir, "apps", "site");
    mkdirSync(appDir, { recursive: true });

    // Write the package manifest.
    writeFileSync(
      join(appDir, "package.blood"),
      `Package {\n    name: "site"\n    src: "."\n    entry: "site.main"\n    deps: [Dep { name: "md" }]\n}\n`,
      "utf8"
    );

    // Copy the Blood source.
    cpSync(join(__dirname, "site.blood"), join(appDir, "site.blood"));

    // Copy the records JSON.
    cpSync(join(__dirname, "records.json"), join(appDir, "records.json"));

    // Run the Blood compiler.
    console.error("Running Blood compiler...");
    execFileSync(bloodBin, ["run"], {
      cwd: appDir,
      stdio: "inherit",
      env: { ...process.env, BLOOD_BIN: bloodBin },
    });

    // Copy generated files from the workspace to blood/dist/.
    const distDir = join(repoRoot, "blood", "dist");
    mkdirSync(distDir, { recursive: true });

    // Radar changes daily, so its renderer ships as WebAssembly and runs in the Worker.
    const radarDir = join(workdir, "apps", "radar");
    mkdirSync(radarDir, { recursive: true });
    cpSync(join(__dirname, "radar.blood"), join(radarDir, "radar.blood"));
    writeFileSync(
      join(radarDir, "package.blood"),
      `Package {\n    name: "radar"\n    src: "."\n    entry: "radar.radar_render"\n    deps: []\n    caps: []\n    ffi: Ffi { symbols: ["radar_render"] }\n}\n`,
      "utf8"
    );
    execFileSync(bloodBin, [
      "build", "radar.radar_render", "--emit", "cdylib", "--target", "wasm32-unknown-unknown",
      "--opt", "z", "-o", join(distDir, "radar.wasm"),
    ], { cwd: workdir, stdio: "inherit" });

    // The Blood program writes to "dist/" relative to the app dir.
    const workspaceDist = join(appDir, "dist");
    if (existsSync(workspaceDist)) {
      cpSync(workspaceDist, distDir, { recursive: true });
      console.error(`Generated files copied to blood/dist/`);
    } else {
      console.error("Warning: no dist/ directory found in workspace");
    }

    // Stage Blood candidate files into _blood namespace for Worker packaging.
    // Smallest genuine PROD slice: ONLY /projects index.
    const bloodNamespace = join(distDir, "_blood");
    mkdirSync(bloodNamespace, { recursive: true });

    // Copy /projects index with unique name
    const projectsSrc = join(distDir, "projects", "index.html");
    const projectsDest = join(bloodNamespace, "projects-index.html");
    if (existsSync(projectsSrc)) {
      cpSync(projectsSrc, projectsDest);
      console.error(`Staged ${projectsSrc} -> ${projectsDest}`);
    }

    // Wrap raw fragment HTML in JSON for React app import
    const fragmentSrc = join(distDir, "projects", "fragment.html");
    const fragmentJsonDest = join(distDir, "projects", "projects-fragment.json");
    if (existsSync(fragmentSrc)) {
      const fragmentHtml = readFileSync(fragmentSrc, "utf-8");
      const fragmentJson = JSON.stringify({ html: fragmentHtml }, null, 2);
      writeFileSync(fragmentJsonDest, fragmentJson, "utf-8");
      console.error(`Wrapped fragment HTML -> ${fragmentJsonDest}`);
    }

    // Stage route-scoped native blog rows without synthesizing markup in Node.
    const blogRowsDir = join(distDir, "blog", "rows");
    const blogArtifactDest = join(distDir, "blog", "blog-rows.json");
    const blogArtifact = stageBlogRows(blogRowsDir, blogArtifactDest);
    console.error(`Staged ${blogArtifact.length} native blog rows -> ${blogArtifactDest}`);

    // Copy Blood-specific assets with unique names
    cpSync(join(__dirname, "enhancements.js"), join(bloodNamespace, "enhancements.js"));
    console.error("Staged enhancements.js");

    // Build CSS and stage with unique name (no immutable without content hashes)
    execFileSync("node", ["blood/build-css.mjs"], {
      cwd: repoRoot,
      stdio: "inherit",
    });

    const cssSrc = join(distDir, "globals.css");
    if (existsSync(cssSrc)) {
      cpSync(cssSrc, join(bloodNamespace, "field-notes.css"));
      console.error("Staged field-notes.css");
    }

    // Preserve the generated 404.html (public/ has a redirect placeholder)
    const generated404 = join(appDir, "dist", "404.html");
    if (existsSync(generated404)) {
      cpSync(generated404, join(distDir, "404.html"));
      console.error("Preserved generated 404.html");
    }

    // Count generated files.
    function countFiles(dir) {
      let count = 0;
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          count += countFiles(full);
        } else {
          count++;
        }
      }
      return count;
    }

    const fileCount = countFiles(distDir);
    console.error(`Total generated files: ${fileCount}`);
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
}

export function stageBlogRows(rowsDir, artifactDest) {
  if (!existsSync(rowsDir)) {
    throw new Error(`Native blog row directory is missing: ${rowsDir}`);
  }
  const rowNames = readdirSync(rowsDir)
    .filter((name) => /^\d{2}\.json$/.test(name))
    .sort();
  if (rowNames.length === 0) {
    throw new Error(`No native blog rows found in ${rowsDir}`);
  }
  const rows = rowNames.map((name, index) => {
    if (name.slice(0, 2) !== String(index + 1).padStart(2, "0")) {
      throw new Error(`Native blog row order is invalid at ${name}; expected ${String(index + 1).padStart(2, "0")}.json`);
    }
    const row = JSON.parse(readFileSync(join(rowsDir, name), "utf-8"));
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new Error(`Native blog row ${name} is not an object`);
    }
    if (Object.keys(row).sort().join(",") !== "html,slug") {
      throw new Error(`Native blog row ${name} must contain exactly slug and html`);
    }
    if (typeof row.slug !== "string" || row.slug.length === 0) {
      throw new Error(`Native blog row ${name} has no slug`);
    }
    if (typeof row.html !== "string" || !row.html.startsWith("<a ") || !row.html.endsWith("</a>")) {
      throw new Error(`Native blog row ${name} is not a complete anchor`);
    }
    if (!row.html.includes(`href="/blog/${encodeURIComponent(row.slug)}"`)) {
      throw new Error(`Native blog row ${name} href does not match its slug`);
    }
    return { slug: row.slug, html: row.html };
  });
  const slugs = rows.map((row) => row.slug);
  if (new Set(slugs).size !== slugs.length) {
    throw new Error("Native blog rows contain duplicate slugs");
  }
  writeFileSync(artifactDest, `${JSON.stringify(rows, null, 2)}\n`, "utf-8");
  return rows;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();