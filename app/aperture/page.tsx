import PageHero from "@/components/PageHero";
import GalleryTile from "@/components/GalleryTile";
import NativeList from "@/components/NativeList";
import { getGalleries } from "@/lib/content";
import { PUBLIC_SITE_URL } from "@/lib/public-site";

export const metadata = {
  title: "Aperture",
  description:
    "A selection of photography — moody, minimalistic and textured.",
  alternates: { canonical: `${PUBLIC_SITE_URL}/aperture` },
  openGraph: {
    title: "Aperture",
    description: "A selection of photography — moody, minimalistic and textured.",
    url: `${PUBLIC_SITE_URL}/aperture`,
    images: [`${PUBLIC_SITE_URL}/api/og?title=Aperture&subtitle=Lucas%20Hanson%20Photography`],
  },
  twitter: {
    card: "summary_large_image",
    title: "Aperture",
    description: "A selection of photography — moody, minimalistic and textured.",
    images: [`${PUBLIC_SITE_URL}/api/og?title=Aperture&subtitle=Lucas%20Hanson%20Photography`],
  },
};

export default function Aperture() {
  const galleries = getGalleries();

  return (
    <>
      <PageHero
        eyebrow="Photography"
        title="Aperture"
        description="Why Aperture? 'Portfolio' was taken, so I chose Aperture. Here is a selection of moments I have captured — I'm still finding my style, but I like moody, minimalistic, or something with texture like a painting."
      />
      <section className="mx-auto w-full max-w-6xl px-6 pb-24">
        <NativeList kind="galleries" ids={galleries.map((g) => g.id)} className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {galleries.map((g, i) => (
            <GalleryTile key={g.id} gallery={g} reveal={i < 4} />
          ))}
        </NativeList>
      </section>
    </>
  );
}
