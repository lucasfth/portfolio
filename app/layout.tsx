import "./globals.css";
import Script from "next/script";
import Footer from "@/components/Footer";
import { TitleReveals } from "@/components/TerminalReveal";
import ScrollToTop from "@/components/ScrollToTop";
import Header from "@/components/Header";
import StatsBeacon from "@/components/StatsBeacon";
import localFont from "next/font/local";
import { PUBLIC_SITE_URL, RSS_URL } from "@/lib/public-site";

// Ordinary unmasked Obel Mono, self-hosted with its OFL license.
const obelMono = localFont({
  src: [
    { path: "../public/fonts/obel-mono/ObelMono-VF.woff2", weight: "100 900", style: "normal" },
    { path: "../public/fonts/obel-mono/ObelMono-Italic-VF.woff2", weight: "100 900", style: "italic" },
  ],
  display: "swap",
  variable: "--font-obel-mono",
});

const sourceSerif = localFont({
  src: [
    { path: "../public/fonts/source-serif-4/SourceSerif4Variable-Roman.ttf.woff2", weight: "200 900", style: "normal" },
    { path: "../public/fonts/source-serif-4/SourceSerif4Variable-Italic.ttf.woff2", weight: "200 900", style: "italic" },
  ],
  display: "swap",
  variable: "--font-source-serif",
});

const sourceSans = localFont({
  src: [
    { path: "../public/fonts/source-sans-3/SourceSans3VF-Upright.ttf.woff2", weight: "200 900", style: "normal" },
    { path: "../public/fonts/source-sans-3/SourceSans3VF-Italic.ttf.woff2", weight: "200 900", style: "italic" },
  ],
  display: "swap",
  variable: "--font-source-sans",
});

export const metadata = {
  metadataBase: new URL(PUBLIC_SITE_URL),
  title: {
    default: "Lucas Hanson | Software Engineer & Photographer",
    template: "%s | Lucas Hanson",
  },
  description:
    "Software engineer and photographer in Copenhagen. Explore Lucas Hanson's projects, writing and photography.",
  keywords:
    "software developer, portfolio, personal website, IT University of Copenhagen, DHI, hand gesture interaction, hybrid meetings, JavaScript, React, Python, ITU, Lucas Hanson",
  authors: [{ name: "Lucas Frey Torres Hanson" }],
  // Icons are synced from lucasfth/brand v1 (scripts/sync.sh); do not edit them here.
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  manifest: "/manifest.json",
  alternates: {
    // rss.xml is generated at build time by scripts/generateRSS.js.
    types: { "application/rss+xml": RSS_URL },
  },
  openGraph: {
    type: "website",
    url: PUBLIC_SITE_URL,
    siteName: "Lucas Hanson",
    title: "Lucas Hanson | Software Engineer & Photographer",
    description:
      "Software engineer and photographer in Copenhagen. Portfolio, projects and writing.",
    images: [`${PUBLIC_SITE_URL}/api/og?title=Lucas%20Hanson&subtitle=Software%20Engineer%20%26%20Photographer`],
  },
  twitter: {
    card: "summary_large_image",
    title: "Lucas Hanson | Software Engineer & Photographer",
    description:
      "Software engineer and photographer in Copenhagen. Portfolio, projects and writing.",
    images: [`${PUBLIC_SITE_URL}/api/og?title=Lucas%20Hanson&subtitle=Software%20Engineer%20%26%20Photographer`],
  },
};

// Strips Grammarly extension attributes before React hydrates to avoid
// hydration mismatches. Kept as a static, non-interactive inline script via
// next/script (beforeInteractive) so it is not flagged as raw HTML injection.
const EXTENSION_CLEANUP = `;(function(){
  try{
    var ATTRS = ['data-new-gr-c-s-check-loaded','data-gr-ext-installed'];
    function clean(){
      try{
        var b = document && document.body;
        if(!b) return false;
        var removed = false;
        ATTRS.forEach(function(a){ if(b.hasAttribute && b.hasAttribute(a)){ b.removeAttribute && b.removeAttribute(a); removed = true; }});
        return removed;
      }catch(e){ return false; }
    }
    if(clean()) return;
    var observer = new MutationObserver(function(mutations, obs){
      if(clean()){ try{ obs.disconnect(); }catch(e){} }
    });
    try{
      observer.observe(document.documentElement || document, { childList: true, subtree: true });
    }catch(e){/* ignore */}
    var attempts = 0;
    var interval = setInterval(function(){ attempts++; if(clean() || attempts>20){ clearInterval(interval); try{ observer.disconnect(); }catch(e){} } }, 50);
  }catch(e){}
})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {

  return (
    <html lang="en" className={`${obelMono.variable} ${sourceSerif.variable} ${sourceSans.variable}`}>
      <head>
        <Script id="extension-cleanup" strategy="beforeInteractive">
          {EXTENSION_CLEANUP}
        </Script>
      </head>
      <body className="grain">
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        <Header />
        <main id="main-content" aria-label="Page content" tabIndex={-1}>
          {children}
          <TitleReveals />
        </main>
        <Footer />
        <ScrollToTop />
        <StatsBeacon />
      </body>
    </html>
  );
}
