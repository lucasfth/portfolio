import ThemeImage from "./ThemeImage";
import Link from "next/link";

interface HeroProps {
  tagline: string;
  heroImage?: string;
  heroImageLight?: string;
  heroImageDark?: string;
}

export default function Hero({
  tagline,
  heroImage,
  heroImageLight,
  heroImageDark,
}: HeroProps) {
  return (
    <section className="fn-hero">
      <div className="fn-hero-copy">
        <h1 className="fn-hero-heading">Hi, I&apos;m Lucas.</h1>
        <p data-terminal-heading className="fn-hero-intro">{tagline} I write about the software I build and the hardware I run it on.</p>
        <div className="fn-hero-actions">
          <Link href="/about" className="fn-hero-link">
            More about me
          </Link>
        </div>
      </div>
      {(heroImage || heroImageLight || heroImageDark) && (
        <figure className="fn-hero-media">
          <div className="fn-hero-image-wrap" data-terminal-media>
            <ThemeImage
              image={heroImage}
              imageLight={heroImageLight}
              imageDark={heroImageDark}
              alt="Snow-covered landscape"
              width={800}
              height={533}
              priority
              className="fn-hero-image"
            />
          </div>
          <figcaption className="fn-hero-caption" data-ascii="skip">
            Snow / DSCF5108
          </figcaption>
        </figure>
      )}
    </section>
  );
}