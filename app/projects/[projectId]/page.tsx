import ThemeImage from "@/components/ThemeImage";
import Link from "next/link";
import Markdown from "@/components/Markdown";
import Reveal from "@/components/Reveal";
import { getProjects, getProject } from "@/lib/content";
import { PUBLIC_SITE_URL } from "@/lib/public-site";
import { ArrowLeft } from "lucide-react";

export function generateStaticParams() {
  return getProjects().map((project) => ({ projectId: project.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const project = getProject(projectId);
  if (!project) return { title: "Project not found" };
  const url = `${PUBLIC_SITE_URL}/projects/${projectId}`;
  const ogImageUrl = `${PUBLIC_SITE_URL}/api/og?title=${encodeURIComponent(
    project.title
  )}&subtitle=${encodeURIComponent("Lucas Hanson Project")}`;
  return {
    title: project.title,
    description: project.description,
    keywords: project.keywords,
    alternates: { canonical: url },
    openGraph: {
      title: project.title,
      description: project.description,
      url,
      images: [ogImageUrl],
    },
    twitter: {
      card: "summary_large_image",
      title: project.title,
      description: project.description,
      images: [ogImageUrl],
    },
  };
}

export default async function ProjectDetail({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const project = getProject(projectId);

  if (!project) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-40 text-center">
        <h1 className="font-heading text-4xl">Project not found</h1>
        <Link href="/projects" className="mt-6 inline-block text-muted-foreground hover:text-foreground">
          Back to projects
        </Link>
      </div>
    );
  }

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": project.schemaType || "CreativeWork",
    name: project.title,
    description: project.description,
    url: `${PUBLIC_SITE_URL}/projects/${project.slug}`,
    keywords: project.keywords?.join(", "),
    dateCreated: project.date,
    author: { "@type": "Person", name: "Lucas Hanson", url: PUBLIC_SITE_URL },
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <header className="relative px-6 pt-32 pb-10 sm:pt-40">
        <div className="mx-auto w-full max-w-[45rem]">
          <Link
            href="/projects"
            className="group mb-10 inline-flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft size={14} className="transition-transform group-hover:-translate-x-1" />
            Projects
          </Link>
          <h1 className="font-heading text-4xl leading-[1.05] tracking-tight sm:text-6xl">
            {project.title}
          </h1>
          {project.tagline && (
            <p className="mt-4 max-w-xl text-lg text-muted-foreground">
              {project.tagline}
            </p>
          )}
          {project.tags && project.tags.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-2">
              {project.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-border px-3 py-1 font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
        {(project.image || project.imageLight || project.imageDark) && (
          <div className="mx-auto mt-10 w-full max-w-[45rem]">
            <div data-terminal-media className="relative aspect-[16/9] w-full overflow-hidden rounded-[var(--media-radius)] border border-border">
              <ThemeImage
                image={project.image} imageLight={project.imageLight} imageDark={project.imageDark}
                alt={project.title}
                fill
                priority
                sizes="(max-width: 768px) 100vw, 896px"
                className="object-cover"
              />
            </div>
          </div>
        )}
      </header>

      <article className="mx-auto w-full max-w-3xl px-6 pb-24">
        <Markdown>{project.body}</Markdown>
      </article>
    </>
  );
}
