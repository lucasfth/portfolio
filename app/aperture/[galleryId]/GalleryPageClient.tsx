"use client";

import { useEffect, useMemo, useState } from "react";
import type React from "react";
import Image from "next/image";
import DetailHeader from "@/components/DetailHeader";
import Lightbox from "@/components/Lightbox";
import { Camera } from "lucide-react";
import type { GalleryImage } from "@/lib/content";
import "./GalleryPage.css";

interface GalleryPageClientProps {
  title: string;
  description: string;
  afterword?: React.ReactNode;
  images: GalleryImage[];
  /** Photo buttons rendered by Blood, in the same order as `images`. */
  nativeGrid?: string;
}

export default function GalleryPageClient({
  title,
  description,
  afterword,
  images,
  nativeGrid,
}: GalleryPageClientProps) {
  const [enlargedIndex, setEnlargedIndex] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  // Stable object: opening the lightbox must not rebuild the grid and drop focus.
  const nativeHtml = useMemo(
    () => (nativeGrid ? { __html: nativeGrid } : undefined),
    [nativeGrid],
  );

  function openNativeImage(event: React.MouseEvent<HTMLDivElement>) {
    const item = (event.target as Element).closest(".gallery-item");
    const index = item ? Array.from(event.currentTarget.children).indexOf(item) : -1;
    if (index >= 0) setEnlargedIndex(index);
  }

  return (
    <>
      <DetailHeader backHref="/aperture" backLabel="Aperture" title={title}>
          {description && (
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground">
              {description}
            </p>
          )}
          <p className="mt-4 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
            <Camera size={14} />
            {images.length} {images.length === 1 ? "photo" : "photos"}
          </p>
          {afterword && (
            <div className="mt-6 max-w-xl text-sm text-muted-foreground">
              {afterword}
            </div>
          )}
      </DetailHeader>

      <div className="gallery-container pb-20">
        {nativeHtml ? (
          // Disables the Blood buttons until the click handler is attached.
          <fieldset className="m-0 min-w-0 border-0 p-0" disabled={!ready}>
            <div
              className="gallery-grid"
              data-renderer="blood"
              onClick={openNativeImage}
              dangerouslySetInnerHTML={nativeHtml}
            />
          </fieldset>
        ) : (
          <div className="gallery-grid">
            {images.map((image, index) => (
              <button
                key={image.src}
                className="gallery-item"
                disabled={!ready}
                onClick={() => setEnlargedIndex(index)}
                aria-label={`Enlarge image ${image.alt}`}
              >
                <Image
                  src={image.src}
                  alt={image.alt}
                  width={800}
                  height={600}
                  sizes="(max-width: 600px) 100vw, (max-width: 800px) 50vw, 25vw"
                  className="gallery-image"
                />
                {image.camera || image.date ? (
                  <span className="gallery-meta">
                    {image.camera ?? ""}
                    {image.camera && image.date ? " · " : ""}
                    {image.date ?? ""}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        )}
      </div>

      {enlargedIndex !== null && (
        <Lightbox
          images={images}
          initialIndex={enlargedIndex}
          onClose={() => setEnlargedIndex(null)}
        />
      )}
    </>
  );
}
