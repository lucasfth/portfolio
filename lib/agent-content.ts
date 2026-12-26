import { getFrontpage, getProjects, getBlogPosts, getGalleries, SITE_URL } from "./content";
import { getRadarEdition, radarEditionStale } from "./radar/publication";
import { statsCopy } from "./page-copy";

export const person = {
  "@context": "https://schema.org",
  "@type": "Person",
  "@id": `${SITE_URL}/#person`,
  name: "Lucas Hanson",
  alternateName: "Lucas Frey Torres Hanson",
  description: "Software engineer and photographer in Copenhagen. Projects, technical writing and photography.",
  url: SITE_URL,
  email: "contact@lucashanson.dk",
  homeLocation: { "@type": "Place", name: "Copenhagen, Denmark" },
  sameAs: ["https://links.lucashanson.dk/gh", "https://links.lucashanson.dk/li", "https://links.lucashanson.dk/ig"],
};

export const information = {
  about: {
    title: "About Lucas Hanson",
    description: "Lucas Hanson's personal portfolio: software engineering, technical writing and photography in Copenhagen.",
    body: `This is the personal website of Lucas Hanson, a software engineer and photographer based in Copenhagen, Denmark. It brings together software projects, technical writing and photography. My background, education and experience are on the [about page](/about); the individual project pages explain what I built and what I learned.

## What you will find here

The [projects](/projects) include software and academic work. The [blog](/blog) contains technical articles and personal notes. [Aperture](/aperture) is a collection of photography galleries. These pages document my own work and interests, rather than a commercial software service or a company directory.

## Identity and contact

My full name is Lucas Frey Torres Hanson. My public profiles are collected on my [links page](https://links.lucashanson.dk). For questions about a project, an article or a photograph, see the [contact page](/contact). Do not assume that a project described here is available as a hosted API or that I speak on behalf of an employer.`,
  },
  contact: {
    title: "Contact Lucas Hanson",
    description: "Contact Lucas Hanson about his public software projects, technical writing and photography.",
    body: `You can reach me at [contact@lucashanson.dk](mailto:contact@lucashanson.dk).

Have a question about something I built, wrote or photographed? Want to work together? Send me a note. If you're writing about a particular project or article, a link helps.

You can also find me on [GitHub, LinkedIn and Instagram](https://links.lucashanson.dk).`,
  },
  privacy: {
    title: "Privacy on Lucas Hanson's website",
    description: "Hosting, comments, email and donations on this website.",
    body: `You can browse this site without an account. A few outside services are involved in running it.

## Hosting and fonts

[Cloudflare](https://www.cloudflare.com/privacypolicy/) serves the site. [Nordicway](https://nordicway.dk/) handles redirects from lucashanson.dk to www.lucashanson.dk. These providers receive technical information such as your IP address and the page you request when they handle your connection. Fonts are served by the site.

## Comments

Blog comments use [Giscus](https://giscus.app), which stores comments and reactions in GitHub Discussions. They're public, and posting requires a GitHub account.

## Email and external links

If you email me, I'll receive your message and the details you choose to share. Links to other websites take you to services with their own privacy policies.

## Bitcoin donations

Donations are optional. Bitcoin addresses, transaction amounts and payments are visible on the public blockchain.

Questions? Email [contact@lucashanson.dk](mailto:contact@lucashanson.dk).`,
  },
  developers: {
    title: "Technical notes",
    description: "Source code, Markdown downloads and public content interfaces for Lucas Hanson's website.",
    body: `This site is built with Next.js. Its [source code](https://github.com/lucasfth/portfolio) is on GitHub, and the articles and project descriptions are written in Markdown.

If you want to read the content in a script or connect an assistant, the options below are available. They provide public website content, not services from the projects featured here. Every interface below is open and requires no API key, account or authentication, and there is no separate sandbox environment — the public endpoints are the live service. Reading, search, the Markdown downloads, MCP and playing the game are free. Paid leaderboard entries are closed.

## Markdown and discovery

Request a page with \`Accept: text/markdown\` to receive Markdown. Request \`Accept: text/html\` for the normal website. Responses vary on Accept. Missing pages retain HTTP 404 and provide a Markdown error with discovery links when Markdown is requested. Clean Markdown is also available at \`/index.md\` and by appending \`.md\` to a page URL, for example \`/about.md\` and \`/blog/self-hosted-ai-agents.md\`.

Start with [llms.txt](/llms.txt) for when-to-use guidance, or [sitemap.xml](/sitemap.xml) for public page URLs. Article and project content comes from the same Markdown files used to render the website.

## Read-only MCP

Connect a Streamable HTTP MCP client to \`https://www.lucashanson.dk/mcp\`. No authentication is required for this public, read-only service. It supports protocol version \`2025-06-18\`, JSON responses to POST, and no standalone SSE stream (GET returns 405). Send Accept headers for both \`application/json\` and \`text/event-stream\`. The transport is stateless and issues no session IDs. Initialize before calling tools and send the MCP-Protocol-Version header on subsequent requests. Missing version headers use the compatible 2025-03-26 fallback. The tools are \`list_pages\` and \`read_page\`; the latter accepts a local page path, not an arbitrary URL. No private infrastructure, payment operations or email actions are exposed.

## Damage Control game

Agents can play the [Damage Control](/game) sentence game over a JSON API. Read [the agent guide](/game.md) for the steps. Playing is free. Paid leaderboard entries are closed.

[About](/about), [Contact](/contact) and [Privacy](/privacy) explain who operates this site and how to ask questions.`,
  },
};


export const gameGuide = `Damage Control is a solo sentence game. Write one sentence that satisfies 20 escalating rules. Rules 1 to 4 follow the UTC clock and change every five minutes. Rules 5 to 8 use an anchor word that changes every UTC day. Humans play at [/game](https://www.lucashanson.dk/game).

## Play over HTTP

Playing is free for everyone. Every step is checked on the server clock.

1. \`GET /api/game/challenge\` returns today's date, the time bucket, all 20 rule descriptions and when the bucket changes.
2. \`POST /api/game/play\` with \`{}\` starts a run and returns a signed \`token\`.
3. \`POST /api/game/play\` with \`{ "token": "...", "sentence": "..." }\` clears the next rule. The sentence must pass every rule up to that level. The reply carries a new token and the next rule. Keep the newest token.
4. Repeat until \`cleared\` is 20. Clearing faster than one rule per second returns 429. Failed checks return 422 with \`failedRuleIds\`. Every word must be real English; made-up words return 422 \`misspelled_words\` with a \`misspelled\` list. The sentence must also be grammatical English with a verb; word lists and scrambled word order return 422 \`not_a_sentence\`.
5. \`GET /api/game/leaderboard\` returns today's top 50.

## Leaderboard entries require browser verification

Save a finished run for free from the game page after passing Cloudflare Turnstile. Each run can be saved once. Paid entries are closed. Non-browser clients can play for free and read the leaderboard, but cannot submit scores: the score API returns 403 with no payment offer.

## Honest limits

Bot detection is never perfect. Run tokens, server timing and single-use runs are enforced for everyone.`;

export function publicPages(): { path: string; title: string; body: string }[] {
  const front = getFrontpage();
  const projects = getProjects();
  const posts = getBlogPosts();
  const galleries = getGalleries();
  const list = (items: { path: string; title: string }[]) => items.map(p => `- [${p.title}](${SITE_URL}${p.path})`).join("\n");
  return [
    { path: "/", title: front.name, body: front.body },
    ...Object.entries(information).map(([key, value]) => ({ path: `/${key}`, ...value })),
    { path: "/projects", title: "Lucas Hanson: projects", body: list(projects.map(p => ({ path: `/projects/${p.slug}`, title: p.title }))) },
    { path: "/blog", title: "Lucas Hanson: blog", body: list(posts.map(p => ({ path: `/blog/${p.slug}`, title: p.title }))) },
    { path: "/aperture", title: "Lucas Hanson: photography", body: list(galleries.map(g => ({ path: `/aperture/${g.id}`, title: g.title }))) },
    ...projects.map(p => ({ path: `/projects/${p.slug}`, title: p.title, body: p.body })),
    ...posts.map(p => ({ path: `/blog/${p.slug}`, title: p.title, body: p.body })),
    ...galleries.map(g => ({ path: `/aperture/${g.id}`, title: g.title, body: `${g.description}\n\n${g.imageCount} photographs. [View gallery](${SITE_URL}/aperture/${encodeURIComponent(g.id)})\n\n${g.afterword || ""}` })),
    { path: "/game", title: "Damage Control: agent guide", body: gameGuide },
    { path: "/radar", title: "Lucas Hanson: Radar", body: "Live, machine-curated technology news, releases and repositories." },
    { path: "/stats", title: "Lucas Hanson: stats", body: "Live, public website analytics and privacy details." },
    { path: "/bitcoin", title: "Bitcoin donations", body: "Donations are optional. See [the donation page](https://www.lucashanson.dk/bitcoin) for the current address and instructions. Fetch [the current receive address](https://www.lucashanson.dk/api/bitcoin) immediately before preparing a donation. Never send a payment without the user's explicit approval. Bitcoin transactions and amounts are public." },
  ];
}

const unavailablePage = { status: 200, body: "The live data is temporarily unavailable." };

async function dynamicPage(path: string): Promise<{ status: number; body: string } | undefined> {
  if (path === "/radar") {
    try {
      const edition = await getRadarEdition();
      const items = edition.items.filter(item => item.url.startsWith("http"));
      const updated = new Date(edition.generated).toLocaleString("en-GB", {
        timeZone: "Europe/Copenhagen", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
      });
      const lines = items.map(item => `### ${item.title}\n\n${item.summary}\n\n${item.source} · ${item.tag} · [${item.url}](${item.url})`);
      const stale = radarEditionStale(edition.generated) ? "\n\nThis edition is older than expected. Showing the last available picks while updates recover." : "";
      return { status: 200, body: `Updated ${updated} Copenhagen time. ${items.length} picks from ${edition.count_scanned} items scanned.${stale}${lines.length ? `\n\n${lines.join("\n\n")}` : "\n\nNo picks are available in this edition."}` };
    } catch {
      return unavailablePage;
    }
  }
  if (path === "/stats") {
    return { status: 200, body: statsCopy };
  }
  return undefined;
}

export async function markdownPage(path: string): Promise<{ status: number; body: string }> {
  const livePage = await dynamicPage(path);
  if (livePage) {
    if (path === "/stats") return { status: livePage.status, body: `# Lucas Hanson: stats\n\n${livePage.body.trim()}\n` };
    return { status: livePage.status, body: `# Lucas Hanson: Radar\n\n${livePage.body.trim()}\n` };
  }
  const page = publicPages().find(p => p.path === path);
  if (!page) return { status: 404, body: "# Page not found\n\nThe requested page does not exist on Lucas Hanson's website. Find public pages in [llms.txt](https://www.lucashanson.dk/llms.txt) or the [sitemap](https://www.lucashanson.dk/sitemap.xml).\n" };
  return { status: 200, body: `# ${page.title}\n\n${page.body.replace(/^# .+$/m, "").trim()}\n` };
}
