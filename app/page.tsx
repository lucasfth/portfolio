import ThemeImage from "@/components/ThemeImage";
import { person } from "@/lib/agent-content";
import Link from "next/link";
import Hero from "@/components/Hero";
import SectionHeading from "@/components/SectionHeading";
import Reveal from "@/components/Reveal";
import Markdown from "@/components/Markdown";
import ExperienceTimeline from "@/components/ExperienceTimeline";
import ProjectShowcase from "@/components/ProjectShowcase";
import PostRow from "@/components/PostRow";
import HomeGalleries from "@/components/HomeGalleries";
import {
  getFrontpage,
  parseFrontpage,
  getProjects,
  getBlogPosts,
  getGalleries,
  getGalleryImages,
  type FrontpageSection,
} from "@/lib/content";
import { ArrowUpRight } from "lucide-react";
import { PUBLIC_SITE_URL, RSS_URL } from "@/lib/public-site";

export const metadata = {
  alternates: { canonical: PUBLIC_SITE_URL, types: { "application/rss+xml": RSS_URL } },
};

/** Strip the leading `#` heading + the legacy profile-picture image line. */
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

function Section({
  section,
  index,
}: {
  section: FrontpageSection;
  index: string;
}) {
  return (
    <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:py-24">
      <SectionHeading index={index} title={section.title} />
      {section.entries.length > 0 ? (
        <ExperienceTimeline entries={section.entries} />
      ) : (
        <div className="max-w-3xl">
          <Markdown>{section.content}</Markdown>
        </div>
      )}
    </section>
  );
}

export default async function Home() {
  const front = getFrontpage();
  const { intro, sections } = parseFrontpage(front.body);
  const projects = getProjects().slice(0, 4);
  const posts = getBlogPosts().slice(0, 3);
  const galleries = getGalleries();
  const galleryImages = await Promise.all(
    galleries.map((g) => getGalleryImages(g.id))
  );

  const aboutSections = sections.filter((s) =>
    ["IT Work experience", "Volunteering", "Writing", "Languages", "Education"].includes(
      s.title
    )
  );

  let sectionCounter = 0;
  const nextIndex = () => `0${++sectionCounter}`;

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(person).replace(/</g, "\\u003c") }} />
      <Hero name={front.name} tagline={front.tagline} heroImage={front.heroImage} heroImageLight={front.heroImageLight} heroImageDark={front.heroImageDark} />

      {/* Projects (auto-discovered) */}
      {projects.length > 0 && (
        <section id="projects" className="mx-auto w-full max-w-6xl scroll-mt-28 px-6 py-16 sm:py-24">
          <SectionHeading
            index={nextIndex()}
            title="Selected projects"
            description="Software, systems and research I have worked on."
          />
          <ProjectShowcase projects={projects.map(({slug,title,tagline,image,imageLight,imageDark,tags}) => ({slug,title,tagline,image,imageLight,imageDark,tags}))} />
          <Reveal className="mt-10">
            <Link
              href="/projects"
              className="group inline-flex min-h-8 items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              All projects
              <ArrowUpRight
                size={16}
                className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
              />
            </Link>
          </Reveal>
        </section>
      )}

      {/* Blog (auto-discovered) */}
      {posts.length > 0 && (
        <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:py-24">
          <SectionHeading
            index={nextIndex()}
            title="Latest writing"
            description="Notes on software, self-hosting and the tools I use."
          />
          <div>
            {posts.map((post, i) => (
              <Reveal key={post.slug} delay={i * 60}>
                <PostRow post={{ ...post, body: "" }} index={i} />
              </Reveal>
            ))}
          </div>
          <Reveal className="mt-10">
            <Link
              href="/blog"
              className="group inline-flex min-h-8 items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              All posts
              <ArrowUpRight
                size={16}
                className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
              />
            </Link>
          </Reveal>
        </section>
      )}

      {/* About */}
      <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:py-24">
        <SectionHeading index={nextIndex()} title="About me" />
        <div className="grid grid-cols-1 gap-10 md:grid-cols-[minmax(0,340px)_1fr] md:gap-16">
          {(front.profileImage || front.profileImageLight || front.profileImageDark) && (
            <Reveal>
              <div className="relative aspect-square w-full max-w-[340px] overflow-hidden rounded-3xl border border-border">
                <ThemeImage
                  image={front.profileImage} imageLight={front.profileImageLight} imageDark={front.profileImageDark}
                  alt="Portrait of Lucas Hanson"
                  fill
                  sizes="340px"
                  className="object-cover"
                  style={{ filter: "grayscale(100%) contrast(1.05)" }}
                />
                <div className="absolute inset-0 rounded-3xl ring-1 ring-inset ring-white/10" />
              </div>
            </Reveal>
          )}
          <Reveal delay={80}>
            <div className="text-base leading-relaxed text-foreground/90">
              <Markdown>{introText(intro)}</Markdown>
            </div>
          </Reveal>
        </div>
      </section>

      {aboutSections.map((s) => (
        <Section key={s.title} section={s} index={nextIndex()} />
      ))}


      <HomeGalleries galleries={galleries.map(({id,title},i) => ({id,title,imageCount:galleryImages[i].length}))} galleryImages={galleryImages.map(images => images.slice(0,2).map(({src,alt}) => ({src,alt})))} index={nextIndex()} />
    </>
  );
}
