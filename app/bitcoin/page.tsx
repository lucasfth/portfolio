import type { Metadata, ResolvingMetadata } from "next";
import Markdown from "@/components/Markdown";
import PageHero from "@/components/PageHero";
import PageSection from "@/components/PageSection";
import { bitcoinCopy } from "@/lib/page-copy";
import BitcoinDonation from "./BitcoinDonation";
import "./BitcoinDonation.css";
import { PUBLIC_SITE_URL } from "@/lib/public-site";

const url = `${PUBLIC_SITE_URL}/bitcoin`;

export async function generateMetadata(_: unknown, parent: ResolvingMetadata): Promise<Metadata> {
  return {
    title: "Bitcoin donations",
    description: "An optional Bitcoin donation to support Lucas Hanson's work.",
    alternates: { canonical: url },
    openGraph: { ...(await parent).openGraph, url },
  };
}

export default function BitcoinPage() {
  return (
    <div className="bitcoin-page">
      <PageHero title="Bitcoin donations" />
      <section className="bitcoin-stage" aria-label="Donate Bitcoin">
        <div className="bitcoin-rings" aria-hidden="true">
          <div className="bitcoin-ring bitcoin-ring-inner" />
          <div className="bitcoin-ring bitcoin-ring-middle" />
          <div className="bitcoin-ring bitcoin-ring-outer" />
          <div className="bitcoin-orbit"><span /></div>
        </div>
        <BitcoinDonation />
      </section>
      <PageSection className="pb-16" aria-label="How donations work">
        <Markdown>{bitcoinCopy}</Markdown>
      </PageSection>
    </div>
  );
}
