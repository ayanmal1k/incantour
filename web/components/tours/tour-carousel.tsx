"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "@/components/ui/icons";
import type { GalleryImageItem } from "@/lib/wordpress/types";

type TourCarouselProps = {
  images: GalleryImageItem[];
  tourTitle?: string;
};

/**
 * 2-up horizontal carousel on desktop / 1-up on mobile (matching reference site rhythm),
 * with an interactive lightbox viewer when clicking any photo.
 */
export function TourCarousel({ images, tourTitle = "Tour" }: TourCarouselProps) {
  const [startIndex, setStartIndex] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const normalized = images
    .filter((img) => Boolean(img?.url))
    .map((img, idx) => ({
      url: img.url,
      alt: img.alt || `${tourTitle} - foto ${idx + 1}`,
    }));

  const count = normalized.length;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (lightboxIndex === null) return;
      if (e.key === "Escape") {
        setLightboxIndex(null);
      } else if (e.key === "ArrowRight") {
        setLightboxIndex((prev) => (prev !== null ? (prev + 1) % count : 0));
      } else if (e.key === "ArrowLeft") {
        setLightboxIndex((prev) => (prev !== null ? (prev - 1 + count) % count : 0));
      }
    }

    if (lightboxIndex !== null) {
      document.body.style.overflow = "hidden";
      window.addEventListener("keydown", onKeyDown);
    } else {
      document.body.style.overflow = "";
    }

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [lightboxIndex, count]);

  if (count === 0) return null;

  const handlePrevSlide = () => {
    setStartIndex((prev) => (prev - 1 + count) % count);
  };

  const handleNextSlide = () => {
    setStartIndex((prev) => (prev + 1) % count);
  };

  // Compute the two visible slides on desktop (if only 1 photo exists, show 1 cleanly)
  const firstIdx = startIndex % count;
  const secondIdx = count > 1 ? (startIndex + 1) % count : null;

  return (
    <div className="rounded-2xl bg-white p-3 sm:p-4 shadow-[0_10px_30px_rgba(0,0,0,0.06)] border border-slate-100">
      <div className="relative">
        <div className={`grid gap-3 ${secondIdx !== null ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`}>
          <button
            type="button"
            onClick={() => setLightboxIndex(firstIdx)}
            className="group relative aspect-[16/9] w-full overflow-hidden rounded-xl bg-slate-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#E6A532]"
            aria-label={`Apri foto ${firstIdx + 1}: ${normalized[firstIdx].alt}`}
          >
            <Image
              src={normalized[firstIdx].url}
              alt={normalized[firstIdx].alt}
              fill
              sizes="(max-width: 768px) 100vw, 420px"
              className="object-cover transition-transform duration-500 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />
          </button>

          {secondIdx !== null && (
            <button
              type="button"
              onClick={() => setLightboxIndex(secondIdx)}
              className="group relative hidden md:block aspect-[16/9] w-full overflow-hidden rounded-xl bg-slate-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#E6A532]"
              aria-label={`Apri foto ${secondIdx + 1}: ${normalized[secondIdx].alt}`}
            >
              <Image
                src={normalized[secondIdx].url}
                alt={normalized[secondIdx].alt}
                fill
                sizes="420px"
                className="object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />
            </button>
          )}
        </div>

        {/* Navigation Arrows */}
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrevSlide}
              aria-label="Immagine precedente"
              className="absolute left-2 top-1/2 -translate-y-1/2 z-10 flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900/60 text-white backdrop-blur-sm transition hover:bg-[#1B5E5F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E6A532] cursor-pointer"
            >
              <ChevronLeftIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={handleNextSlide}
              aria-label="Immagine successiva"
              className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900/60 text-white backdrop-blur-sm transition hover:bg-[#1B5E5F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E6A532] cursor-pointer"
            >
              <ChevronRightIcon className="h-5 w-5" />
            </button>
          </>
        )}
      </div>

      {/* Pagination dots when > 1 slide */}
      {count > 1 && (
        <div className="mt-3 flex items-center justify-center gap-1.5">
          {normalized.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setStartIndex(idx)}
              aria-label={`Vai alla foto ${idx + 1}`}
              className={`h-2 rounded-full transition-all cursor-pointer ${
                idx === firstIdx ? "w-6 bg-[#E6A532]" : "w-2 bg-slate-200 hover:bg-slate-300"
              }`}
            />
          ))}
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {lightboxIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative flex w-full max-w-5xl flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              aria-label="Chiudi galleria"
              className="absolute -top-12 right-0 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 transition cursor-pointer"
            >
              <XIcon className="h-6 w-6" />
            </button>
            <div className="relative h-[70vh] w-full">
              <Image
                src={normalized[lightboxIndex].url}
                alt={normalized[lightboxIndex].alt}
                fill
                priority
                className="object-contain"
              />
            </div>
            {count > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setLightboxIndex((prev) => (prev !== null ? (prev - 1 + count) % count : 0))}
                  aria-label="Immagine precedente"
                  className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-3 text-white hover:bg-black/85 transition cursor-pointer"
                >
                  <ChevronLeftIcon className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxIndex((prev) => (prev !== null ? (prev + 1) % count : 0))}
                  aria-label="Immagine successiva"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-3 text-white hover:bg-black/85 transition cursor-pointer"
                >
                  <ChevronRightIcon className="h-6 w-6" />
                </button>
              </>
            )}
            <div className="mt-4 text-center text-sm text-white/85">
              <span>{normalized[lightboxIndex].alt}</span>
              <span className="mx-2">•</span>
              <span>
                {lightboxIndex + 1} di {count}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
