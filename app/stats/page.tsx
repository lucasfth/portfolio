import Markdown from "@/components/Markdown";
import PageHero from "@/components/PageHero";
import PageSection from "@/components/PageSection";
import { statsCopy } from "@/lib/page-copy";
import StatsLive from "@/components/StatsLive";
import { PUBLIC_SITE_URL } from "@/lib/public-site";
import { emptyOverview, fetchStatsOverview, isStatsSetupError } from "@/lib/stats/store";

export const dynamic = "force-dynamic";

const DESCRIPTION =
  "Live, public analytics for this site. One row in Supabase Postgres per visit, written server-side only. No cookies or raw IP addresses stored. Daily keyed IP hashes estimate unique visitors.";

export const metadata = {
  title: "Stats",
  description: DESCRIPTION,
  alternates: { canonical: `${PUBLIC_SITE_URL}/stats` },
  openGraph: {
    title: "Stats",
    description: DESCRIPTION,
    url: `${PUBLIC_SITE_URL}/stats`,
    images: [`${PUBLIC_SITE_URL}/api/og?title=Stats&subtitle=Lucas%20Hanson`],
  },
  twitter: {
    card: "summary_large_image",
    title: "Stats",
    description: DESCRIPTION,
    images: [`${PUBLIC_SITE_URL}/api/og?title=Stats&subtitle=Lucas%20Hanson`],
  },
};

const numberFormat = new Intl.NumberFormat("en-GB");

export default async function StatsPage() {
  let overview = emptyOverview();
  let available = false;
  let setupError = false;
  try {
    overview = await fetchStatsOverview();
    available = true;
  } catch (error) {
    setupError = isStatsSetupError(error);
  }

  const firstVisit = overview.first_visit
    ? new Date(overview.first_visit).toLocaleString("en-GB", {
        timeZone: "Europe/Copenhagen",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <>
      <PageHero eyebrow="Live" title="Stats" description={DESCRIPTION} />
      <PageSection wide className="pb-24">
        <p className="mb-10 font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
          {available
            ? `${numberFormat.format(overview.total)} visits recorded. First visit ${
                firstVisit ?? "unknown"
              }, Copenhagen time.`
            : setupError
              ? "The stats database is being set up. This page goes live once the migration lands."
              : "The stats are temporarily unavailable."}
        </p>
        <StatsLive initial={overview} available={available} />
        <div className="mt-20 border-t border-border pt-8">
          <div className="max-w-3xl">
            <Markdown>{statsCopy}</Markdown>
          </div>
        </div>
      </PageSection>
    </>
  );
}