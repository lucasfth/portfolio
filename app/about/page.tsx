import ThemeImage from "@/components/ThemeImage";
import Markdown from "@/components/Markdown";
import PageHero from "@/components/PageHero";
import ExperienceTimeline from "@/components/ExperienceTimeline";
import { information } from "@/lib/agent-content";
import {
  getFrontpage,
  parseFrontpage,
  type FrontpageSection,
} from "@/lib/content";
import { PUBLIC_SITE_URL } from "@/lib/public-site";

const page = information.about;

function introText(markdown: string): string {
  return markdown
    .split("\n")
    .filter(
      (l) =>
        !l.trim().startsWith("#") && !/^!\s*\[profile picture\]/i.test(l.trim())
    )
    .join("\n")
    .trim();
}

function AboutSection({ section }: { section: FrontpageSection }) {
  return (
    <section className="mx-auto w-full max-w-3xl px-6 py-12">
      <h2 className="font-heading text-3xl tracking-tight mb-6">{section.title}</h2>
      {section.entries.length > 0 ? (
        <ExperienceTimeline entries={section.entries} />
      ) : (
        <Markdown>{section.content}</Markdown>
      )}
    </section>
  );
}

export const metadata = {
  title: page.title,
  description: page.description,
  alternates: { canonical: `${PUBLIC_SITE_URL}/about` },
  openGraph: {
    title: page.title,
    description: page.description,
    url: `${PUBLIC_SITE_URL}/about`,
    images: [
      `${PUBLIC_SITE_URL}/api/og?title=` + encodeURIComponent(page.title),
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: page.title,
    description: page.description,
    images: [
      `${PUBLIC_SITE_URL}/api/og?title=` + encodeURIComponent(page.title),
    ],
  },
};

export default function Page() {
  const front = getFrontpage();
  const { intro, sections } = parseFrontpage(front.body);

  const cvSections = sections.filter((s) =>
    [
      "IT Work experience",
      "Volunteering",
      "Writing",
      "Languages",
      "Education",
    ].includes(s.title)
  );

  return (
    <>
      <PageHero title={page.title} />

      {/* Portrait + intro from frontpage */}
      <section className="mx-auto w-full max-w-3xl px-6 py-12">
        {front.profileImage && (
          <div className="mb-8">
            <ThemeImage
              image={front.profileImage}
              imageLight={front.profileImageLight}
              imageDark={front.profileImageDark}
              alt="Portrait of Lucas Hanson"
              width={340}
              height={340}
              className="rounded-2xl object-cover"
              style={{ filter: "grayscale(100%) contrast(1.05)" }}
            />
          </div>
        )}
        <Markdown>{introText(intro)}</Markdown>
      </section>

      {/* Existing about copy */}
      <section className="mx-auto w-full max-w-3xl px-6 py-12">
        <Markdown>{page.body}</Markdown>
      </section>

      {/* Complete CV moved from homepage */}
      {cvSections.map((s) => (
        <AboutSection key={s.title} section={s} />
      ))}
    </>
  );
}