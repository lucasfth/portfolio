import PageHero from "@/components/PageHero";
import PostRow from "@/components/PostRow";
import Reveal from "@/components/Reveal";
import { getBlogPosts } from "@/lib/content";
import { PUBLIC_SITE_URL } from "@/lib/public-site";
import generatedBlogRows from "@/lib/generated/blog-rows.json";

type BlogRow = { slug: string; html: string };
const blogRows: BlogRow[] | null = generatedBlogRows as BlogRow[] | null;

export const metadata = {
  title: "Blog",
  description:
    "Thoughts, experiences and insights on software development, photography and life.",
  alternates: { canonical: `${PUBLIC_SITE_URL}/blog` },
  openGraph: {
    title: "Blog",
    description:
      "Thoughts, experiences and insights on software development, photography and life.",
    url: `${PUBLIC_SITE_URL}/blog`,
    images: [`${PUBLIC_SITE_URL}/api/og?title=Blog&subtitle=Lucas%20Hanson`],
  },
  twitter: {
    card: "summary_large_image",
    title: "Blog",
    description:
      "Thoughts, experiences and insights on software development, photography and life.",
    images: [`${PUBLIC_SITE_URL}/api/og?title=Blog&subtitle=Lucas%20Hanson`],
  },
};

export default function Blog() {
  const posts = getBlogPosts();

  return (
    <>
      <PageHero
        eyebrow="Writing"
        title="Blog"
        description="Thoughts, experiences and insights on software development, photography and the odd thing in between."
      />
      <section className="mx-auto w-full max-w-6xl px-6 pb-24">
        <div>
          {posts.map((post, i) => (
            <Reveal key={post.slug} delay={i * 60}>
              {blogRows?.[i]?.slug === post.slug ? (
                <div dangerouslySetInnerHTML={{ __html: blogRows[i].html }} />
              ) : (
                <PostRow post={post} index={i} />
              )}
            </Reveal>
          ))}
        </div>
      </section>
    </>
  );
}
