import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";

import { TourCard } from "@/components/tour-card";
import { RelatedBlogsSidebar } from "@/components/tours/related-blogs-sidebar";
import { TourBookingCard } from "@/components/tours/tour-booking-card";
import { TourDetailContent } from "@/components/tours/tour-detail-content";
import { TourDetailHero } from "@/components/tours/tour-detail-hero";
import { ArrowRightIcon } from "@/components/ui/icons";
import { evaluateTourAvailability } from "@/lib/tours/availability";
import {
  extractEntityMetadata,
  getRelatedPackages,
  getRelatedPosts,
  getTour,
  getTours,
  getToursByIds,
} from "@/lib/wordpress/client";
import type { Tour } from "@/lib/wordpress/types";

type TourDetailPageProps = {
  params: Promise<{ slug: string }>;
};

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>?/gm, "")
    .replace(/&#8217;|&apos;/g, "'")
    .replace(/&#8211;/g, "–")
    .replace(/&#8212;/g, "—")
    .replace(/&amp;|&#038;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .trim();
}

function formatPrice(price?: string | number): string {
  if (price === undefined || price === null || price === "") return "";
  const num = typeof price === "number" ? price : parseFloat(String(price).replace(",", "."));
  if (isNaN(num)) return String(price);
  return num.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
}

export const dynamicParams = true;
export const revalidate = 60;

export async function generateStaticParams() {
  try {
    const tours = await getTours(100);
    const params: { slug: string }[] = [];
    for (const tour of tours) {
      if (tour.slug) {
        params.push({ slug: String(tour.slug) });
      }
      if (tour.id) {
        params.push({ slug: String(tour.id) });
      }
    }
    return params;
  } catch (error) {
    console.error("Failed to generate static params for tours:", error);
    return [];
  }
}

export async function generateMetadata({ params }: TourDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const tour = await getTour(slug);

  if (!tour) {
    return {
      title: "Tour non trovato - IncanTour",
      description: "Il tour selezionato non è disponibile.",
    };
  }

  const baseMeta = extractEntityMetadata(tour, "IncanTour");
  const rawTitle = tour.title?.rendered ? stripHtml(tour.title.rendered) : "Dettaglio Tour";

  return {
    ...baseMeta,
    title: `${rawTitle} - IncanTour`,
    description:
      baseMeta.description ||
      `Scopri i dettagli, il programma e le tariffe per ${rawTitle} organizzato da IncanTour.`,
  };
}

export default async function TourDetailPage({ params }: TourDetailPageProps) {
  const { slug } = await params;
  const tour = await getTour(slug);

  if (!tour) {
    notFound();
  }

  const rawTags = tour.acf?.Tags
    ? String(tour.acf.Tags)
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    : [];

  // Fetch related blog articles matching tour tags (or fallback with notice)
  const relatedPostsResult = await getRelatedPosts(rawTags, 3);

  // Fetch related / combinable tour packages (prefer curated related_tour_ids if flagged & set)
  const curatedIds = tour.offerConfig.enable_extras ? tour.offerConfig.related_tour_ids : [];
  const hasCuratedRelated = curatedIds.length > 0;
  let relatedTours: Tour[] = [];
  try {
    if (hasCuratedRelated) {
      relatedTours = await getToursByIds(curatedIds, tour.id);
    }
    if (relatedTours.length < 3) {
      const packages = await getRelatedPackages(6);
      const existingIds = new Set([tour.id, ...relatedTours.map((t) => t.id)]);
      relatedTours = [
        ...relatedTours,
        ...packages.filter((t) => !existingIds.has(t.id)),
      ].slice(0, 3);
    }
  } catch {
    relatedTours = [];
  }

  const title = tour.title?.rendered ? stripHtml(tour.title.rendered) : "Tour IncanTour";
  const formattedPrice = formatPrice(tour.acf?.Price);
  const availability = evaluateTourAvailability(tour.offerConfig);

  // Schema.org Structured Data
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "TouristTrip",
    name: title,
    description:
      tour.offerConfig.short_description ||
      (tour.excerpt?.rendered ? stripHtml(tour.excerpt.rendered) : title),
    image: tour.featuredImageUrl,
    touristType: tour.acf?.type || "Tour",
    offers: tour.acf?.Price
      ? {
          "@type": "Offer",
          price: String(tour.acf.Price).replace(/[^0-9.]/g, ""),
          priceCurrency: "EUR",
          availability: availability.isOpen
            ? "https://schema.org/InStock"
            : "https://schema.org/OutOfStock",
          validFrom: tour.offerConfig.valid_from || undefined,
          validThrough: tour.offerConfig.valid_to || undefined,
        }
      : undefined,
    provider: {
      "@type": "TravelAgency",
      name: "IncanTour",
      url: "https://incantour.it",
    },
  };

  return (
    <>
      {/* Schema.org Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <main className="min-h-screen bg-slate-50 pb-28">
        {/* Hero Section */}
        <TourDetailHero tour={tour} />

        {/* Content Section: 2 Columns Layout */}
        <div className="container mx-auto mt-12 px-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-10 items-start">
            {/* Main Content Column (2/3) */}
            <div className="lg:col-span-2 space-y-10">
              <TourDetailContent tour={tour} />

              {/* Tags Section if available */}
              {rawTags.length > 0 && (
                <div className="rounded-2xl bg-white p-6 sm:p-8 shadow-[0_10px_30px_rgba(0,0,0,0.06)] border border-slate-100">
                  <h3 className="text-xl font-bold text-[#1B5E5F] mb-4">Tematiche e Tag</h3>
                  <div className="flex flex-wrap gap-2.5">
                    {rawTags.map((tag, idx) => (
                      <span
                        key={idx}
                        className="rounded-full bg-gradient-cool px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Sidebar Column (1/3) - Sticky booking card and vertically stacked related blogs */}
            <aside className="lg:col-span-1 space-y-8 lg:sticky lg:top-28">
              <TourBookingCard tour={tour} />
              <RelatedBlogsSidebar
                posts={relatedPostsResult.posts}
                hasExactMatch={relatedPostsResult.hasExactMatch}
                tourTags={rawTags}
              />
            </aside>
          </div>

          {/* Related / Combinable Tours */}
          {relatedTours.length > 0 && (
            <section className="mt-20 pt-16 border-t border-slate-200" aria-labelledby="related-tours-heading">
              <div className="mb-10 text-center sm:text-left flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <span className="text-xs uppercase tracking-wider font-bold text-[#E6A532]">
                    {hasCuratedRelated ? "Abbina al tuo viaggio" : "Continua a esplorare"}
                  </span>
                  <h3 id="related-tours-heading" className="text-2xl sm:text-3xl font-bold text-[#1B5E5F] mt-1">
                    {hasCuratedRelated ? "Esperienze & Servizi Combinabili" : "Potrebbero interessarti anche"}
                  </h3>
                </div>
                <Link
                  href="/tours"
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#E6A532] hover:text-[#1B5E5F] transition"
                >
                  <span>Tutti i tour</span>
                  <ArrowRightIcon className="h-4 w-4" />
                </Link>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {relatedTours.map((relTour) => (
                  <TourCard key={relTour.id} tour={relTour} />
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Mobile Floating Bottom Bar (Sticky only on mobile screens) */}
        <div
          data-tour-mobile-cta
          className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-6 py-3.5 shadow-2xl flex items-center justify-between lg:hidden"
        >
          <div>
            <span className="block text-[11px] text-slate-500 font-semibold uppercase tracking-wider">
              {availability.isOpen ? "A partire da" : "Stato Offerta"}
            </span>
            <span className={`block text-lg font-extrabold ${availability.isOpen ? "text-[#E6A532]" : "text-rose-600"}`}>
              {availability.isOpen ? formattedPrice || "Su richiesta" : availability.statusLabel}
            </span>
          </div>
          {availability.isOpen ? (
            <Link
              href={`/prenota?tour=${tour.id}`}
              className="rounded-full bg-gradient-warm px-6 py-2.5 text-sm font-bold text-white shadow-gold hover:scale-105 transition"
            >
              Prenota Ora
            </Link>
          ) : (
            <a
              href={`https://wa.me/393384357143?text=${encodeURIComponent(`Salve IncanTour, vorrei info per: "${title}"`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-emerald-700 transition"
            >
              WhatsApp
            </a>
          )}
        </div>
      </main>
    </>
  );
}
