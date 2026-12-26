import { ArrowUpRight } from "lucide-react";
import PageHero from "@/components/PageHero";
import PageSection from "@/components/PageSection";
import { PUBLIC_SITE_URL } from "@/lib/public-site";
import { renderRadar } from "@/lib/radar/native";
import { getRadarEdition, radarEditionStale, type RadarEdition } from "@/lib/radar/publication";

type RadarItem = RadarEdition["items"][number];

// The publisher can land on a different Worker instance from the reader.
export const dynamic = "force-dynamic";

const DESCRIPTION =
  "A daily, machine-curated list of tech news, releases and repos I care about. Collected from feeds, Reddit, GitHub and Hacker News, ranked and summarised by a local LLM.";

export const metadata = {
  title: "Radar",
  description: DESCRIPTION,
  alternates: { canonical: `${PUBLIC_SITE_URL}/radar` },
  openGraph: {
    title: "Radar",
    description: DESCRIPTION,
    url: `${PUBLIC_SITE_URL}/radar`,
    images: [`${PUBLIC_SITE_URL}/api/og?title=Radar&subtitle=Lucas%20Hanson`],
  },
  twitter: {
    card: "summary_large_image",
    title: "Radar",
    description: DESCRIPTION,
    images: [`${PUBLIC_SITE_URL}/api/og?title=Radar&subtitle=Lucas%20Hanson`],
  },
};

const TAGS: Record<string, string> = {
  "local-llm": "Local LLM",
  agents: "Agents",
  models: "Models",
  devtools: "Dev tools",
  security: "Security",
  selfhosting: "Self-hosting",
  "danish-tech": "Danish tech",
  web: "Web",
  research: "Research",
  other: "Other",
};

async function getRadar(): Promise<RadarEdition | null> {
  try {
    return await getRadarEdition();
  } catch {
    return null;
  }
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export default async function Radar() {
  const data = await getRadar();
  const items = (data?.items ?? []).filter((i) => i.url.startsWith("http"));
  const groups = new Map<string, RadarItem[]>();
  for (const item of items) {
    const tag = TAGS[item.tag] ? item.tag : "other";
    groups.set(tag, [...(groups.get(tag) ?? []), item]);
  }
  const order = Object.keys(TAGS).filter((t) => groups.has(t));
  const updated = data
    ? new Date(data.generated).toLocaleString("en-GB", {
        timeZone: "Europe/Copenhagen",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  const stale = data ? radarEditionStale(data.generated) : false;
  const status = updated
    ? `Updated ${updated} Copenhagen time. ${items.length} picks from ${data?.count_scanned ?? 0} items scanned.`
    : "The radar is temporarily unavailable.";
  const notice = stale
    ? "This edition is older than expected. Showing the last available picks while updates recover."
    : "";
  const native = renderRadar({
    status,
    notice,
    items: items.map(({ title, url, summary, source, tag }) => ({ title, url, summary, source, tag, host: host(url) })),
  });
  if (native) {
    return (
      <>
        <PageHero eyebrow="Daily" title="Radar" description={DESCRIPTION} />
        <PageSection wide className="pb-24">
          <div dangerouslySetInnerHTML={{ __html: native }} />
        </PageSection>
      </>
    );
  }

  return (
    <>
      <PageHero eyebrow="Daily" title="Radar" description={DESCRIPTION} />
      <PageSection wide className="pb-24">
        <p className="mb-10 font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
          {status}
        </p>
        {notice && (
          <p role="status" className="mb-8 text-sm text-muted-foreground">
            {notice}
          </p>
        )}
        {order.map((tag) => (
          <div key={tag} className="mb-14">
            <h2 className="mb-2 text-[11px] font-medium uppercase tracking-[0.28em] text-muted-foreground">
              {TAGS[tag]}
            </h2>
            <ul>
              {groups.get(tag)!.map((item) => (
                <li key={item.url} className="border-b border-border">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-start justify-between gap-6 py-5 transition-colors duration-300 hover:bg-foreground/[0.03]"
                  >
                    <div className="min-w-0 wrap-anywhere">
                      <h3 className="text-lg font-medium tracking-tight">{item.title}</h3>
                      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{item.summary}</p>
                      <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                        {item.source}
                        {host(item.url) ? ` / ${host(item.url)}` : ""}
                      </p>
                    </div>
                    <ArrowUpRight
                      size={16}
                      className="mt-1 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                    />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </PageSection>
    </>
  );
}
