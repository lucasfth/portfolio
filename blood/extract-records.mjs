/**
 * Extract all structured records from the existing typed content loaders.
 * Writes blood/records.json for the Blood generator to consume.
 */
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  getBlogPosts,
  getProjects,
  getGalleries,
  getFrontpage,
  getGalleryImages,
  introText,
  parseFrontpage,
} from "../lib/content.ts";
import { information, person } from "../lib/agent-content.ts";
import { PUBLIC_SITE_URL } from "../lib/public-site.js";
import { homePhotos } from "../lib/home-photos.ts";
import {
  bitcoinCopy,
  gameAgentCopy,
  gameIntroCopy,
  gameRulesCopy,
  statsCopy,
} from "../lib/page-copy.ts";
import { nativeBodyKey } from "../lib/native-body-key.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

async function main() {
  // Content from existing loaders
  const posts = getBlogPosts();
  const projects = getProjects();
  const galleries = getGalleries();
  const front = getFrontpage();
  const { intro, sections } = parseFrontpage(front.body);

  // Gallery images (async)
  const galleryImages = {};
  for (const g of galleries) {
    galleryImages[g.id] = await getGalleryImages(g.id);
  }

  // Static pages from agent-content
  const staticPages = {
    about: information.about,
    contact: information.contact,
    privacy: information.privacy,
    developers: information.developers,
  };

  // Frontpage sections for about page
  const cvSections = sections.filter((s) =>
    ["IT Work experience", "Volunteering", "Writing", "Languages", "Education"].includes(s.title)
  );

  function formatDate(iso) {
  if (!iso || iso === "1970-01-01") return "";
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const records = {
    site_url: PUBLIC_SITE_URL,
    frontpage: {
      name: front.name,
      tagline: front.tagline,
      profileImage: front.profileImage || "",
      heroImage: front.heroImage || "",
      heroImageLight: front.heroImageLight || "",
      heroImageDark: front.heroImageDark || "",
      intro,
      cvSections,
    },
    posts: posts.map((p, idx) => ({
      slug: p.slug,
      title: p.title,
      description: p.description,
      keywords: p.keywords ? p.keywords.join(", ") : "",
      date: p.date,
      dateLabel: formatDate(p.date),
      rowIndex: String(idx + 1).padStart(2, "0"),
      image: p.image || "",
      imageLight: p.imageLight || "",
      imageDark: p.imageDark || "",
      body: p.body,
    })),
    projects: projects.map((p) => ({
      slug: p.slug,
      title: p.title,
      tagline: p.tagline,
      description: p.description,
      keywords: p.keywords ? p.keywords.join(", ") : "",
      image: p.image || "",
      imageLight: p.imageLight || "",
      imageDark: p.imageDark || "",
      tags: p.tags || [],
      date: p.date || "",
      schemaType: p.schemaType || "",
      body: p.body,
    })),
    galleries: galleries.map((g) => ({
      id: g.id,
      title: g.title,
      description: g.description,
      cover: g.cover || "",
      imageCount: g.imageCount,
      countLabel: `${g.imageCount} ${g.imageCount === 1 ? "photo" : "photos"}`,
      afterword: g.afterword || "",
    })),
    galleryImages,
    homePhotos,
    staticPages,
    person,
  };


  // Post-process: replace non-ASCII characters with HTML entities
  function replaceNonAscii(obj) {
    if (typeof obj === 'string') {
      return obj
        .replace(/→/g, '&rarr;')
        .replace(/←/g, '&larr;')
        .replace(/©/g, '&copy;')
        .replace(/·/g, '&middot;')
        .replace(/é/g, '&eacute;')
        .replace(/É/g, '&Eacute;')
        .replace(/—/g, '&mdash;')
        .replace(/–/g, '&ndash;')
        .replace(/\u201c/g, '&ldquo;')
        .replace(/\u201d/g, '&rdquo;')
        .replace(/\u2018/g, '&lsquo;')
        .replace(/\u2019/g, '&rsquo;');
    } else if (Array.isArray(obj)) {
      return obj.map(replaceNonAscii);
    } else if (obj && typeof obj === 'object') {
      const result = {};
      for (const [key, value] of Object.entries(obj)) {
        result[key] = replaceNonAscii(value);
      }
      return result;
    }
    return obj;
  }

  const processedRecords = replaceNonAscii(records);

  // Every Markdown source the site renders, unmodified: entities would show up
  // literally inside code blocks, and the key must match the page's own source.
  const sources = [
    ...posts.map((p) => p.body),
    ...projects.map((p) => p.body),
    ...galleries.map((g) => g.afterword),
    ...Object.values(staticPages).map((p) => p.body),
    bitcoinCopy,
    statsCopy,
    gameIntroCopy,
    gameAgentCopy,
    gameRulesCopy,
    introText(intro),
    ...cvSections.flatMap((s) =>
      s.entries.length > 0 ? s.entries.map((e) => e.description) : [s.content]
    ),
  ].filter(Boolean);
  processedRecords.bodies = [...new Set(sources)].map((markdown) => ({
    key: nativeBodyKey(markdown),
    markdown,
  }));

  // Row ids must equal the unmodified image paths the gallery pages ask for.
  processedRecords.images = Object.values(galleryImages).flat();

  const outPath = join(__dirname, "records.json");
  writeFileSync(outPath, JSON.stringify(processedRecords, null, 2), "utf8");
  console.log(`Wrote ${outPath}`);
  console.log(`  posts: ${posts.length}`);
  console.log(`  projects: ${projects.length}`);
  console.log(`  galleries: ${galleries.length}`);
  console.log(`  gallery images: ${Object.values(galleryImages).reduce((a, b) => a + b.length, 0)}`);
  console.log(`  static pages: ${Object.keys(staticPages).length}`);
  console.log(`  cv sections: ${cvSections.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
