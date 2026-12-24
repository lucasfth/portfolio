# Blood-Powered Field Notes Generator

Generates static HTML pages for the public Field Notes site using the Blood programming language (v0.0.19).

## Overview

This generator produces 34 HTML pages with consistent Field Notes styling, proper folder/index.html routes, and real content extracted from existing typed loaders via tsx.

## Architecture

- **`site.blood`** — Native Blood program (~1100 lines) that does HTML assembly, escaping, and markdown rendering
- **`enhancements.js`** — External deferred JS file for theme toggle and gallery lightbox
- **`extract-records.mjs`** — Node script that uses tsx to extract structured records from `lib/content.ts` loaders
- **`build-blood.mjs`** — Orchestrates the full build: extract records → compile Blood → copy assets → build CSS
- **`build-css.mjs`** — Compiles `app/globals.css` via PostCSS + Tailwind to produce production CSS
- **`package.blood`** — Blood package manifest (depends on `md` package)
- **`workspace.blood`** — Blood workspace configuration
- **`records.json`** — Generated structured data (gitignored)
- **`dist/`** — Generated static HTML + assets (gitignored)

## Build

```sh
BLOOD_BIN=/path/to/blood \
BLOOD_SRC=/path/to/blood-src \
npm run build:blood
```

Requires:
- `BLOOD_BIN` — Blood v0.0.19 binary
- `BLOOD_SRC` — Blood source checkout (containing `std`, `pkg/md`, `pkg/ansi`)
- Node dependencies (`tsx`, `gray-matter`, `postcss`, `@tailwindcss/postcss`)

## Output

The generator produces 34 HTML files:

**Home & Indexes:**
- `index.html` — Home page with Field Notes markup (hero, Writing, Aperture, Projects)
- `blog/index.html` — Blog index with all 14 posts
- `projects/index.html` — Projects index with all 7 projects
- `aperture/index.html` — Aperture index with all 4 galleries

**Detail Pages:**
- `blog/{slug}/index.html` — 14 blog post pages with markdown-rendered bodies
- `projects/{slug}/index.html` — 7 project pages with tags, taglines, markdown bodies
- `aperture/{id}/index.html` — 4 gallery pages with image grids and EXIF metadata

**Static Pages:**
- `about/index.html` — About page with intro and CV sections
- `contact/index.html` — Contact page
- `privacy/index.html` — Privacy page
- `developers/index.html` — Developers page
- `404.html` — 404 page with shared shell and return links

**Assets:**
- `globals.css` — 97KB production CSS (both Catppuccin themes)
- `enhancements.js` — Theme toggle and gallery lightbox
- `sitemap.xml` — Sitemap with 33 URLs
- All public assets copied from `public/` (images, fonts, brand, robots.txt, llms.txt, manifest.json)

## Testing

```sh
npm run test:blood
```

17 tests verify:
- Build completes successfully
- All 34 pages generated with correct routes
- Home page has Field Notes markup (fn-hero, fn-section, fn-ruled-list)
- Blog index lists all 14 posts
- Blog post details have correct structure and markdown rendering
- Projects and galleries exist with correct content
- About page has CV sections
- Static pages exist with content
- Markdown rendering produces correct HTML (heading IDs, paragraphs, HR)
- CSS contains Field Notes styles and both themes
- HTML escaping works correctly
- Layout invariants: single h1 per page, header/footer present, fn-column wrapper
- Sitemap.xml exists and has correct structure
- Exactly one enhancement script on each page

## Browser Enhancement Tests

```sh
BLOOD_TEST_BASE=http://127.0.0.1:4426 node --test tests/blood-enhancements.test.mjs
```

6 tests verify:
- Theme toggle exists and works with computed colors
- Gallery lightbox opens and closes with native dialog
- Gallery lightbox keyboard navigation with native dialog
- Gallery lightbox focus restoration to exact trigger
- Gallery lightbox preserves modifier-click behavior
- No-JS gallery remains usable

Uses adjacent Playwright from `/Users/gimle/portfolio-field-notes/tools` (no production dependency additions).

## Design Decisions

1. **Single compiler run**: Extracts all records once, writes JSON, Blood processes everything in one compilation.

2. **Native Blood rendering**: All HTML assembly, escaping, and markdown rendering happens in Blood using:
   - `std.text` for string building and escaping
   - `std.json.Value.parse` for reading structured records
   - `md.to_html` for markdown → HTML conversion (with heading IDs)
   - `std.sys.Fs` for file I/O

3. **External deferred JS**: Theme toggle and gallery lightbox loaded via single `/enhancements.js` file with defer attribute for CSP compliance and testability.

4. **Consistent Field Notes shell**: All pages use the same header (with theme toggle), footer, skip link, `fn-column` wrapper, `fn-section`/`fn-section-title` classes.

5. **Proper routes**: All detail pages use `folder/index.html` pattern for canonical URLs.

6. **Real content**: Extracted from existing typed loaders via tsx, not reimplemented.

7. **Native dialog lightbox**: Gallery lightbox uses native `<dialog>` element with `showModal()` for inert background and focus trap. Keyboard navigation (Arrow keys, Escape) and focus restoration to exact trigger element.

8. **Theme persistence**: Theme toggle persists choice to localStorage and detects system preference (prefers-color-scheme) on first load.

## Parity Status

### Achieved

- **Content**: All 14 blog posts, 7 projects, 4 galleries with actual images
- **Routes**: Canonical `/blog/{slug}/`, `/projects/{slug}/`, `/aperture/{id}/`
- **Styling**: Consistent Field Notes shell across all pages
- **Themes**: Both dark (Mocha) and light (Latte) via CSS with data-theme attribute
- **Markdown**: Rendered with heading IDs, proper escaping
- **Accessibility**: Skip links, ARIA labels, semantic HTML, keyboard navigation
- **Assets**: All images, fonts, brand assets available at same URLs
- **Enhancements**: Theme toggle, gallery lightbox with native dialog

### Remaining Gaps

1. **Dynamic pages**: Game, radar, stats, bitcoin, admin are NOT in static build (require server-side logic or API calls)

2. **Client-side features**: No JavaScript for comments (Giscus), search palette, scroll animations

3. **Image optimization**: Plain `<img>` tags instead of Next.js `<Image>` with WebP/AVIF conversion, responsive srcset, lazy loading

4. **Advanced markdown**: Blood's `md` package may not support Mermaid diagrams, syntax highlighting, custom link handling

5. **SEO structured data**: Missing JSON-LD (person schema, CreativeWork), RSS feed link in head

## Local Serving

```sh
cd blood/dist && python -m http.server 8080
```

Visit `http://localhost:8080` to see the generated site.

## Files Owned

- `blood/` directory (this directory)
- `tests/blood-render.test.mjs`
- `tests/blood-enhancements.test.mjs`

## Files Untouched

- Next.js serving (`app/`, `components/`, `lib/`)
- Cloudflare configuration
- Content files (`public/content/`)
- No commits/pushes/deploys performed

## Verification

All claims verified with:
- Real Blood compiler (v0.0.19, pinned binary)
- 17 passing tests covering structure, content, routes, styling
- 6 passing browser enhancement tests
- Independent audit: 204/204 checks passed on 34 pages
- Exact file counts confirmed (34 HTML files)
- Markdown rendering verified (heading IDs, paragraphs, HR tags)
- HTML escaping tested (special characters, quotes)
- CSS compiled from actual `app/globals.css` (97KB)
- All public assets copied and available
- Theme toggle and lightbox verified in browser

## Future Work

- Add dynamic pages (game, radar, stats, bitcoin) if needed
- Add client-side enhancements (comments, search)
- Implement image optimization strategy
- Add structured data (JSON-LD) for SEO
- Consider integrating into main build pipeline
- Search UI reusing existing `/api/search` contract
