import ThemeImage from "@/components/ThemeImage";
import { person } from "@/lib/agent-content";
import Link from "next/link";
import Hero from "@/components/Hero";
import {
  getFrontpage,
  getProjects,
  getBlogPosts,
} from "@/lib/content";
import { PUBLIC_SITE_URL, RSS_URL } from "@/lib/public-site";

export const metadata = {
  alternates: { canonical: PUBLIC_SITE_URL, types: { "application/rss+xml": RSS_URL } },
};

function formatDate(iso: string): string {
  if (!iso || iso === "1970-01-01") return "";
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default async function Home() {
  const front = getFrontpage();
  const projects = getProjects().slice(0, 4);
  const posts = getBlogPosts();

  const featuredPosts = posts.slice(0, 3);
  const remainingPosts = posts.slice(3);

  const aperturePhotos = [
    { id: "urban", title: "Urban", src: "/images/urban/DSCF1786.jpg" },
    { id: "nature", title: "Nature", src: "/images/nature/DSCF2081.jpg" },
    { id: "snow", title: "Snow", src: "/images/snow/DSCF5101-1.jpg" },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(person).replace(/</g, "\\u003c") }} />

      <div className="fn-column">
        {/* Hero */}
        <Hero tagline={front.tagline} heroImage={front.heroImage} heroImageLight={front.heroImageLight} heroImageDark={front.heroImageDark} />

        {/* Writing — latest three tight dated ruled rows */}
        {featuredPosts.length > 0 && (
          <section className="fn-section" id="writing">
            <h2 className="fn-section-title">Writing</h2>
            <div className="fn-ruled-list">
              {featuredPosts.map((post) => {
                const date = formatDate(post.date);
                return (
                  <Link
                    key={post.slug}
                    href={`/blog/${encodeURIComponent(post.slug)}`}
                    className="fn-post-row"
                  >
                    <div className="fn-post-content">
                      <h3 className="fn-post-title">{post.title}</h3>
                      {post.description && (
                        <p className="fn-post-desc">{post.description}</p>
                      )}
                    </div>
                    {date && (
                      <time dateTime={post.date} className="fn-post-date">
                        {date}
                      </time>
                    )}
                  </Link>
                );
              })}
            </div>
            <Link href="/blog" className="fn-archive-link">
              All posts
            </Link>
          </section>
        )}

        {/* Aperture — urban, nature, snow linked to original photos */}
        <section className="fn-section" id="aperture">
          <h2 className="fn-section-title">Aperture</h2>
          <div className="fn-aperture-strip">
            {aperturePhotos.map((photo) => (
              <Link
                key={photo.id}
                href={`/aperture/${encodeURIComponent(photo.id)}`}
                className="fn-aperture-tile"
              >
                <img
                  src={photo.src}
                  alt=""
                  width={400}
                  height={267}
                  className="fn-aperture-image"
                />
                <span className="fn-aperture-label">{photo.title}</span>
              </Link>
            ))}
          </div>
          <Link href="/aperture" className="fn-archive-link">
            All photographs
          </Link>
        </section>

        {/* Projects — compact thumb/name/description rows with archive links */}
        {projects.length > 0 && (
          <section className="fn-section" id="projects">
            <h2 className="fn-section-title">Projects</h2>
            <div className="fn-ruled-list">
              {projects.map((project) => (
                <article key={project.slug} className="fn-project-row">
                  {(project.image || project.imageLight || project.imageDark) && (
                    <Link
                      href={`/projects/${encodeURIComponent(project.slug)}`}
                      className="fn-project-thumb-link"
                      aria-label={project.title}
                    >
                      <ThemeImage
                        image={project.image}
                        imageLight={project.imageLight}
                        imageDark={project.imageDark}
                        alt=""
                        width={64}
                        height={64}
                        sizes="64px"
                        className="fn-project-thumb"
                      />
                    </Link>
                  )}
                  <div className="fn-project-info">
                    <h3 className="fn-project-title">
                      <Link href={`/projects/${encodeURIComponent(project.slug)}`}>
                        {project.title}
                      </Link>
                    </h3>
                    <p className="fn-project-desc">{project.description}</p>
                  </div>
                </article>
              ))}
            </div>
            <Link href="/projects" className="fn-archive-link">
              All projects
            </Link>
          </section>
        )}

        {/* Writing archive — native details disclosure with remaining posts */}
        {remainingPosts.length > 0 && (
          <section className="fn-section">
            <details className="fn-details">
              <summary className="fn-details-summary">
                More writing ({remainingPosts.length})
              </summary>
              <div className="fn-ruled-list fn-details-content">
                {remainingPosts.map((post) => {
                  const date = formatDate(post.date);
                  return (
                    <Link
                      key={post.slug}
                      href={`/blog/${encodeURIComponent(post.slug)}`}
                      className="fn-post-row"
                    >
                      <div className="fn-post-content">
                        <h3 className="fn-post-title">{post.title}</h3>
                        {post.description && (
                          <p className="fn-post-desc">{post.description}</p>
                        )}
                      </div>
                      {date && (
                        <time dateTime={post.date} className="fn-post-date">
                          {date}
                        </time>
                      )}
                    </Link>
                  );
                })}
              </div>
            </details>
          </section>
        )}
      </div>
    </>
  );
}