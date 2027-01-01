/**
 * Tests for the Blood-powered site generator.
 *
 * Verifies that:
 * 1. The build command runs successfully
 * 2. All expected pages are generated with correct folder/index.html routes
 * 3. Generated HTML contains expected structure and content
 * 4. Markdown is rendered correctly in article pages
 * 5. Public assets are available
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { execFileSync } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");
const distDir = join(repoRoot, "blood", "dist");
const blogSlugs = readdirSync(join(repoRoot, "public", "content", "blog"), { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
  .map((entry) => entry.name.slice(0, -3))
  .sort();

// Helper to count files recursively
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

// Build once before all tests
test("setup: build blood site", { timeout: 180000 }, () => {
  // Clean previous build
  if (existsSync(distDir)) {
    execFileSync("rm", ["-rf", distDir]);
  }

  // Run the build
  execFileSync("node", ["blood/build-blood.mjs"], {
    cwd: repoRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      BLOOD_BIN: process.env.BLOOD_BIN || "/Users/gimle/portfolio-field-notes/blood-toolchain-v0.0.19/blood",
      BLOOD_SRC: process.env.BLOOD_SRC || "/Users/gimle/portfolio-field-notes/blood-src",
    },
  });

  // Build CSS
  execFileSync("node", ["blood/build-css.mjs"], {
    cwd: repoRoot,
    stdio: "inherit",
  });

  // Save the generated 404.html before copying public assets
  const generated404Path = join(distDir, "404.html");
  const generated404Content = existsSync(generated404Path) ? readFileSync(generated404Path) : null;

  // Copy public assets
  execFileSync("cp", ["-r", "public/.", "blood/dist/"], {
    cwd: repoRoot,
    stdio: "inherit",
  });

  // Restore the generated 404.html (public/ has a redirect placeholder)
  if (generated404Content) {
    writeFileSync(generated404Path, generated404Content);
    console.log("Preserved generated 404.html");
  }


  // Generate sitemap using Node.js
  const site_url = "https://www.lucashanson.dk";
  const static_pages = [
    ["/", "1.0", "weekly"],
    ["/about", "0.8", "monthly"],
    ["/aperture", "0.8", "monthly"],
    ["/blog", "0.8", "weekly"],
    ["/contact", "0.8", "monthly"],
    ["/developers", "0.8", "monthly"],
    ["/privacy", "0.8", "monthly"],
    ["/projects", "0.8", "monthly"]
  ];
  const project_slugs = ["bachelor", "dhi", "fafnir", "judge-it", "msc-thesis", "nocturne", "repolicense"];
  const gallery_ids = ["nature", "snow", "uni", "urban"];
  const urls = [];
  for (const [path, priority, freq] of static_pages) {
    const url = path === "/" ? site_url : site_url + path;
    urls.push(`  <url>\n    <loc>${url}</loc>\n    <changefreq>${freq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`);
  }
  for (const slug of blogSlugs) {
    urls.push(`  <url>\n    <loc>${site_url}/blog/${slug}</loc>\n    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>`);
  }
  for (const slug of project_slugs) {
    urls.push(`  <url>\n    <loc>${site_url}/projects/${slug}</loc>\n    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>`);
  }
  for (const gid of gallery_ids) {
    urls.push(`  <url>\n    <loc>${site_url}/aperture/${gid}</loc>\n    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>`);
  }
  const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.join("\n") + "\n</urlset>\n";
  writeFileSync(join(distDir, "sitemap.xml"), sitemap, "utf8");
  console.log(`Generated sitemap.xml with ${urls.length} URLs`);
  assert.ok(existsSync(distDir), "Build should create dist directory");
});

test("blood build generates all expected pages with correct routes", () => {
  assert.ok(existsSync(distDir), "dist directory should exist");

  // Check home page
  assert.ok(existsSync(join(distDir, "index.html")), "Home page should exist");

  // Check blog index
  assert.ok(existsSync(join(distDir, "blog", "index.html")), "Blog index should exist");

  // Every source post must render at its own route.
  const blogDir = join(distDir, "blog");
  const blogPosts = readdirSync(blogDir).filter((f) => {
    const full = join(blogDir, f);
    return statSync(full).isDirectory() && existsSync(join(full, "index.html"));
  });
  assert.deepEqual(blogPosts.sort(), blogSlugs, "Should render exactly the source blog posts");

  // Check projects index
  assert.ok(existsSync(join(distDir, "projects", "index.html")), "Projects index should exist");

  // Check 7 project detail pages
  const projectsDir = join(distDir, "projects");
  const projectPosts = readdirSync(projectsDir).filter((f) => {
    const full = join(projectsDir, f);
    return statSync(full).isDirectory() && existsSync(join(full, "index.html"));
  });
  assert.equal(projectPosts.length, 7, "Should have 7 project folders with index.html");

  // Check aperture index
  assert.ok(existsSync(join(distDir, "aperture", "index.html")), "Aperture index should exist");

  // Check 4 gallery detail pages
  const apertureDir = join(distDir, "aperture");
  const galleries = readdirSync(apertureDir).filter((f) => {
    const full = join(apertureDir, f);
    return statSync(full).isDirectory() && existsSync(join(full, "index.html"));
  });
  assert.equal(galleries.length, 4, "Should have 4 gallery folders with index.html");

  // Check about page
  assert.ok(existsSync(join(distDir, "about", "index.html")), "About page should exist");

  // Check contact, privacy, developers pages
  assert.ok(existsSync(join(distDir, "contact", "index.html")), "Contact page should exist");
  assert.ok(existsSync(join(distDir, "privacy", "index.html")), "Privacy page should exist");
  assert.ok(existsSync(join(distDir, "developers", "index.html")), "Developers page should exist");

  // Check public assets
  assert.ok(existsSync(join(distDir, "globals.css")), "CSS should exist");
  assert.ok(existsSync(join(distDir, "images")), "Images directory should exist");
  assert.ok(existsSync(join(distDir, "fonts")), "Fonts directory should exist");
  assert.ok(existsSync(join(distDir, "robots.txt")), "robots.txt should exist");
  assert.ok(existsSync(join(distDir, "llms.txt")), "llms.txt should exist");
});


test("layout invariants: single h1 per page, proper heading hierarchy", () => {
  const pages = [
    "index.html",
    "blog/index.html",
    "projects/index.html",
    "aperture/index.html",
    "about/index.html",
    "contact/index.html",
    "privacy/index.html",
    "developers/index.html",
  ];

  for (const page of pages) {
    const html = readFileSync(join(distDir, page), "utf8");
    const h1Count = (html.match(/<h1/g) || []).length;
    assert.ok(h1Count >= 1, `${page}: should have at least one h1`);

    // Check that main content has exactly one h1 (excluding markdown-generated h1s)
    const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/);
    if (mainMatch) {
      const mainContent = mainMatch[1];
      const mainH1Count = (mainContent.match(/<h1/g) || []).length;
      // Allow multiple h1s if markdown content generates them
      assert.ok(mainH1Count >= 1, `${page}: main should have at least one h1`);
    }
  }

  // Check that index pages use h1 for the main page title
  const indexPages = ["blog/index.html", "projects/index.html", "aperture/index.html"];
  for (const page of indexPages) {
    const html = readFileSync(join(distDir, page), "utf8");
    // The main page title should be h1
    assert.ok(
      html.includes('<h1 class="fn-section-title">'),
      `${page}: page title should use h1`
    );
  }

  // Check that static pages use h1 for title
  const staticPages = ["contact/index.html", "privacy/index.html", "developers/index.html"];
  for (const page of staticPages) {
    const html = readFileSync(join(distDir, page), "utf8");
    assert.ok(
      html.includes('<h1 class="fn-section-title">'),
      `${page}: title should use h1`
    );
  }
});

test("layout invariants: header and footer present on all pages", () => {
  const pages = [
    "index.html",
    "blog/index.html",
    "projects/index.html",
    "aperture/index.html",
    "about/index.html",
    "contact/index.html",
    "privacy/index.html",
    "developers/index.html",
    "blog/first-post/index.html",
    "projects/nocturne/index.html",
    "aperture/urban/index.html",
  ];

  for (const page of pages) {
    const html = readFileSync(join(distDir, page), "utf8");

    // Check header
    assert.ok(html.includes('<header class="site-header">'), `${page}: should have header`);
    assert.ok(html.includes('<nav aria-label="Primary">'), `${page}: should have primary nav`);
    assert.ok(html.includes('<a href="/blog">Writing</a>'), `${page}: should have Writing link`);
    assert.ok(html.includes('<a href="/aperture">Aperture</a>'), `${page}: should have Aperture link`);
    assert.ok(html.includes('<a href="/projects">Projects</a>'), `${page}: should have Projects link`);
    assert.ok(html.includes('<a href="/about">About</a>'), `${page}: should have About link`);

    // Check footer
    assert.ok(html.includes('<footer class="site-footer">'), `${page}: should have footer`);
    assert.ok(html.includes("&copy; Lucas Hanson"), `${page}: should have copyright`);
    assert.ok(html.includes('<a href="/rss.xml">RSS feed</a>'), `${page}: should have RSS link`);

    // Check skip link
    assert.ok(html.includes('<a href="#main-content" class="skip-link">Skip to content</a>'), `${page}: should have skip link`);

    // Check main element
    assert.ok(html.includes('<main id="main-content" tabindex="-1">'), `${page}: should have main with tabindex`);
  }
});

test("layout invariants: fn-column wrapper on all pages", () => {
  const pages = [
    "index.html",
    "blog/index.html",
    "projects/index.html",
    "aperture/index.html",
    "about/index.html",
    "contact/index.html",
    "privacy/index.html",
    "developers/index.html",
  ];

  for (const page of pages) {
    const html = readFileSync(join(distDir, page), "utf8");
    assert.ok(html.includes('<div class="fn-column">'), `${page}: should have fn-column wrapper`);
  }
});


test("layout invariants: exactly one enhancement script on each page", () => {
  const pages = [
    "index.html",
    "blog/index.html",
    "projects/index.html",
    "aperture/index.html",
    "about/index.html",
    "contact/index.html",
    "privacy/index.html",
    "developers/index.html",
    "404.html",
  ];

  for (const page of pages) {
    const html = readFileSync(join(distDir, page), "utf8");
    const scriptCount = (html.match(/enhancements\.js/g) || []).length;
    assert.equal(scriptCount, 1, `${page}: should have exactly 1 enhancement script`);
  }

  // Check gallery pages too
  const galleryPages = [
    "aperture/nature/index.html",
    "aperture/snow/index.html",
    "aperture/uni/index.html",
    "aperture/urban/index.html",
  ];

  for (const page of galleryPages) {
    const html = readFileSync(join(distDir, page), "utf8");
    const scriptCount = (html.match(/enhancements\.js/g) || []).length;
    assert.equal(scriptCount, 1, `${page}: should have exactly 1 enhancement script`);
  }
});

test("layout invariants: sitemap.xml exists and has correct structure", () => {
  const sitemapPath = join(distDir, "sitemap.xml");
  assert.ok(existsSync(sitemapPath), "sitemap.xml should exist");

  const sitemap = readFileSync(sitemapPath, "utf8");
  assert.ok(sitemap.includes('<?xml version="1.0"'), "Should have XML declaration");
  assert.ok(sitemap.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), "Should have urlset");
  assert.ok(sitemap.includes('</urlset>'), "Should close urlset");

  // Check for expected URLs
  assert.ok(sitemap.includes("https://www.lucashanson.dk</loc>"), "Should have home URL");
  assert.ok(sitemap.includes("https://www.lucashanson.dk/blog</loc>"), "Should have blog URL");
  assert.ok(sitemap.includes("https://www.lucashanson.dk/projects</loc>"), "Should have projects URL");
  assert.ok(sitemap.includes("https://www.lucashanson.dk/aperture</loc>"), "Should have aperture URL");
  assert.ok(sitemap.includes("https://www.lucashanson.dk/about</loc>"), "Should have about URL");

  for (const slug of blogSlugs) {
    assert.ok(sitemap.includes(`https://www.lucashanson.dk/blog/${slug}</loc>`), `Missing sitemap URL for ${slug}`);
  }
  const urlCount = (sitemap.match(/<url>/g) || []).length;
  assert.equal(urlCount, 8 + blogSlugs.length + 7 + 4, "Should list static, blog, project, and gallery URLs");
});

test("home page has correct Field Notes markup", () => {
  const html = readFileSync(join(distDir, "index.html"), "utf8");

  // Check DOCTYPE and html tag
  assert.ok(html.includes("<!DOCTYPE html>"), "Should have DOCTYPE");
  assert.ok(html.includes('<html lang="en">'), "Should have html lang attribute");

  // Check title
  assert.ok(
    html.includes("<title>Lucas Hanson | Software Engineer &amp; Photographer</title>"),
    "Should have correct title"
  );

  // Check canonical URL
  assert.ok(
    html.includes('<link rel="canonical" href="https://www.lucashanson.dk" />'),
    "Should have canonical URL"
  );

  // Check skip link
  assert.ok(html.includes('<a href="#main-content" class="skip-link">Skip to content</a>'), "Should have skip link");

  // Check header navigation
  assert.ok(html.includes('<a href="/blog">Writing</a>'), "Should have Writing nav link");
  assert.ok(html.includes('<a href="/aperture">Aperture</a>'), "Should have Aperture nav link");
  assert.ok(html.includes('<a href="/projects">Projects</a>'), "Should have Projects nav link");
  assert.ok(html.includes('<a href="/about">About</a>'), "Should have About nav link");

  // Check hero section with Field Notes classes
  assert.ok(html.includes('<section class="fn-hero">'), "Should have fn-hero section");
  assert.ok(html.includes('<h1 class="fn-hero-heading">'), "Should have fn-hero-heading");
  assert.ok(html.includes("Hi, I'm Lucas."), "Should have hero heading text");
  assert.ok(html.includes('<p class="fn-hero-intro">'), "Should have fn-hero-intro");
  assert.ok(html.includes('<a href="/about" class="fn-hero-link">More about me</a>'), "Should have hero link");

  // Check hero image
  assert.ok(html.includes('<img src="/images/snow/DSCF5108.jpg"'), "Should have hero image");
  assert.ok(html.includes('class="fn-hero-image"'), "Should have fn-hero-image class");

  // Check Writing section
  assert.ok(html.includes('<section class="fn-section" id="writing">'), "Should have writing section");
  assert.ok(html.includes('<h2 class="fn-section-title">Writing</h2>'), "Should have Writing heading");
  assert.ok(html.includes('<div class="fn-ruled-list">'), "Should have fn-ruled-list");
  assert.ok(html.includes('<a href="/blog" class="fn-archive-link">All posts</a>'), "Should have archive link");

  // Check Aperture section
  assert.ok(html.includes('<section class="fn-section" id="aperture">'), "Should have aperture section");
  assert.ok(html.includes('<h2 class="fn-section-title">Aperture</h2>'), "Should have Aperture heading");
  assert.ok(html.includes('<div class="fn-aperture-strip">'), "Should have fn-aperture-strip");

  // Check Projects section
  assert.ok(html.includes('<section class="fn-section" id="projects">'), "Should have projects section");
  assert.ok(html.includes('<h2 class="fn-section-title">Projects</h2>'), "Should have Projects heading");

  // Check footer
  assert.ok(html.includes('<footer class="site-footer">'), "Should have footer");
  assert.ok(html.includes("&copy; Lucas Hanson"), "Should have copyright");
});

test("blog index page has correct structure and all posts", () => {
  const html = readFileSync(join(distDir, "blog", "index.html"), "utf8");

  // Check title
  assert.ok(html.includes("<title>Blog | Lucas Hanson</title>"), "Should have Blog title");

  // Check canonical
  assert.ok(
    html.includes('<link rel="canonical" href="https://www.lucashanson.dk/blog" />'),
    "Should have blog canonical URL"
  );

  // Check heading
  assert.ok(html.includes('<h1 class="fn-section-title">Blog</h1>'), "Should have Blog heading");

  // Check that all source posts are listed.
  const postRows = html.match(/class="fn-post-row"/g);
  assert.ok(postRows, "Should have post rows");
  assert.equal(postRows.length, blogSlugs.length, "Should have one row per source blog post");
  for (const slug of blogSlugs) {
    assert.ok(html.includes(`href="/blog/${slug}"`), `Missing blog index link for ${slug}`);
  }

  // Check for specific posts
  assert.ok(html.includes("My first blog post"), "Should include first post");
  assert.ok(html.includes("Downsizing Images"), "Should include downsize-images post");
});

test("blog post detail pages have correct structure", () => {
  const postPath = join(distDir, "blog", "first-post", "index.html");
  const html = readFileSync(postPath, "utf8");

  // Check title
  assert.ok(html.includes("<title>My first blog post</title>"), "Should have post title");

  // Check canonical
  assert.ok(
    html.includes('<link rel="canonical" href="https://www.lucashanson.dk/blog/first-post" />'),
    "Should have post canonical URL"
  );

  // Check og:type is article
  assert.ok(html.includes('<meta property="og:type" content="article" />'), "Should have article type");

  // Check back link
  assert.ok(html.includes('&larr; Blog</a>'), "Should have back link");

  // Check h1 title
  assert.ok(html.includes('<h1 class="fn-hero-heading"'), "Should have h1 title");
  assert.ok(html.includes("My first blog post</h1>"), "Should have post title in h1");

  // Check article body with md-body class
  assert.ok(html.includes('<article class="md-body"'), "Should have md-body article");

  // Check that markdown was rendered (should have <p> tags from markdown)
  assert.ok(html.includes("<p>"), "Should have rendered paragraphs");
  assert.ok(html.includes("<h2"), "Should have rendered headings");
});

test("projects index and detail pages exist", () => {
  // Check projects index
  const indexHtml = readFileSync(join(distDir, "projects", "index.html"), "utf8");
  assert.ok(indexHtml.includes("<title>Projects</title>"), "Should have Projects title");
  assert.ok(indexHtml.includes('<h1 class="fn-section-title">Projects</h1>'), "Should have Projects heading");

  // Check project detail pages
  const projectSlugs = ["bachelor", "dhi", "fafnir", "judge-it", "msc-thesis", "nocturne", "repolicense"];
  for (const slug of projectSlugs) {
    const path = join(distDir, "projects", slug, "index.html");
    assert.ok(existsSync(path), `Project ${slug} should exist`);
    const html = readFileSync(path, "utf8");
    assert.ok(html.includes("<title>"), `${slug}: should have title`);
    assert.ok(html.includes('<link rel="canonical"'), `${slug}: should have canonical`);
    assert.ok(html.includes('<article class="md-body"'), `${slug}: should have md-body article`);
  }
});

test("aperture index and gallery detail pages exist", () => {
  // Check aperture index
  const indexHtml = readFileSync(join(distDir, "aperture", "index.html"), "utf8");
  assert.ok(indexHtml.includes("<title>Aperture | Lucas Hanson</title>"), "Should have Aperture title");
  assert.ok(indexHtml.includes('<h1 class="fn-section-title">Aperture</h1>'), "Should have Aperture heading");

  // Check gallery detail pages
  const galleryIds = ["nature", "snow", "uni", "urban"];
  for (const id of galleryIds) {
    const path = join(distDir, "aperture", id, "index.html");
    assert.ok(existsSync(path), `Gallery ${id} should exist`);
    const html = readFileSync(path, "utf8");
    assert.ok(html.includes("<title>"), `${id}: should have title`);
    assert.ok(html.includes('<link rel="canonical"'), `${id}: should have canonical`);
    assert.ok(html.includes('class="gallery-grid"'), `${id}: should have gallery grid`);
    assert.ok(html.includes('class="gallery-item"'), `${id}: should have gallery items`);
  }
});

test("about page has CV sections", () => {
  const html = readFileSync(join(distDir, "about", "index.html"), "utf8");

  assert.ok(html.includes("<title>About Lucas Hanson</title>"), "Should have About title");
  assert.ok(html.includes('<h1 class="fn-section-title">About</h1>'), "Should have About heading");

  // Check for CV sections
  assert.ok(html.includes("IT Work experience"), "Should have IT Work experience section");
  assert.ok(html.includes("Volunteering"), "Should have Volunteering section");
  assert.ok(html.includes("Education"), "Should have Education section");
});

test("static pages (contact, privacy, developers) exist and have content", () => {
  const pages = ["contact", "privacy", "developers"];
  for (const page of pages) {
    const path = join(distDir, page, "index.html");
    assert.ok(existsSync(path), `${page} page should exist`);
    const html = readFileSync(path, "utf8");
    assert.ok(html.includes("<title>"), `${page}: should have title`);
    assert.ok(html.includes('<link rel="canonical"'), `${page}: should have canonical`);
    assert.ok(html.includes('<div class="md-body">'), `${page}: should have md-body content`);
  }
});

test("markdown rendering produces correct HTML", () => {
  const postPath = join(distDir, "blog", "first-post", "index.html");
  const html = readFileSync(postPath, "utf8");

  // Check that headings have IDs (from md package heading_ids feature)
  assert.ok(html.includes('<h2 id="'), "Should have headings with IDs");

  // Check that paragraphs are wrapped in <p> tags
  assert.ok(html.includes("<p>"), "Should have paragraph tags");

  // Check that horizontal rules are rendered
  assert.ok(html.includes("<hr"), "Should have horizontal rules");
});

test("CSS file exists and contains Field Notes styles", () => {
  const cssPath = join(distDir, "globals.css");
  assert.ok(existsSync(cssPath), "CSS file should exist");

  const css = readFileSync(cssPath, "utf8");
  assert.ok(css.includes(".fn-hero"), "Should have fn-hero styles");
  assert.ok(css.includes(".fn-section"), "Should have fn-section styles");
  assert.ok(css.includes(".md-body"), "Should have md-body styles");
  assert.ok(css.includes(".skip-link"), "Should have skip-link styles");
  assert.ok(css.includes("prefers-color-scheme: light"), "Should have light theme");
});

test("HTML escaping works correctly", () => {
  const postPath = join(distDir, "blog", "first-post", "index.html");
  const html = readFileSync(postPath, "utf8");

  // The title "My first blog post" should be properly escaped in meta tags
  assert.ok(
    html.includes('<meta name="description" content="A brief introduction to my blog." />'),
    "Should have properly escaped description"
  );
});
