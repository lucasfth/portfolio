import PageHero from "@/components/PageHero";
import ProjectCard from "@/components/ProjectCard";
import { getProjects } from "@/lib/content";
import { PUBLIC_SITE_URL } from "@/lib/public-site";
import fragmentData from "@/lib/generated/projects-fragment.json";

// Blood-generated fragment (checked-in placeholder, overwritten by CI download)
const bloodFragment: string | null = fragmentData.html;

export const metadata = {
  title: "Projects",
  description:
    "A selection of the larger software projects I have worked on.",
  alternates: { canonical: `${PUBLIC_SITE_URL}/projects` },
  openGraph: {
    title: "Projects",
    description: "A selection of the larger software projects I have worked on.",
    url: `${PUBLIC_SITE_URL}/projects`,
    images: [`${PUBLIC_SITE_URL}/api/og?title=Projects&subtitle=Lucas%20Hanson`],
  },
  twitter: {
    card: "summary_large_image",
    title: "Projects",
    description: "A selection of the larger software projects I have worked on.",
    images: [`${PUBLIC_SITE_URL}/api/og?title=Projects&subtitle=Lucas%20Hanson`],
  },
};

export default function Projects() {
  return (
    <>
      <PageHero
        eyebrow="Work"
        title="Projects"
        description="A selection of the larger projects I have worked on. Questions? Reach out via one of the socials in the footer."
      />
      <section className="mx-auto w-full max-w-6xl px-6 pb-24">
        {/* Build-time artifact from repository content; Blood escapes fields before emitting markup. */}
        {bloodFragment ? (
          <div dangerouslySetInnerHTML={{ __html: bloodFragment }} />
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            {getProjects().map((p) => (
              <ProjectCard key={p.slug} project={p} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
