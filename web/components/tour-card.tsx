import Image from "next/image";
import Link from "next/link";

import { CalendarIcon, EyeIcon, MapPinIcon, StarIcon } from "@/components/ui/icons";
import {
  evaluateTourAvailability,
  getTourLocationsList,
  getTourShortDescription,
} from "@/lib/tours/availability";
import type { Tour } from "@/lib/wordpress/types";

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

export type TourCardProps = {
  tour?: Tour;
  id?: number | string;
  title?: string;
  image?: string;
  description?: string;
  price?: string | number;
  type?: string;
  badge?: string;
  detailsHref?: string;
  bookHref?: string;
  detailsLabel?: string;
  bookLabel?: string;
  priority?: boolean;
};

export function TourCard({
  tour,
  id = tour?.id,
  title = tour?.title?.rendered ? stripHtml(tour.title.rendered) : "Esperienza su misura",
  image = tour?.featuredImageUrl || "/assets/images/viaggi.jpg",
  description = (tour ? getTourShortDescription(tour) : "") ||
    (tour?.acf?.description
      ? String(tour.acf.description)
      : tour?.content?.rendered
        ? stripHtml(tour.content.rendered)
        : ""),
  price = tour?.acf?.Price,
  type = (tour?.acf?.type as string) || "Tour",
  badge,
  detailsHref = tour?.slug ? `/tours/${tour.slug}` : id ? `/tours/${id}` : "/tours",
  bookHref = id ? `/prenota?tour=${id}` : "/prenota",
  detailsLabel = "View Details",
  bookLabel = "Book Now",
  priority = false,
}: TourCardProps) {
  const formattedPrice = formatPrice(price);
  const actualType = String(tour?.acf?.type || type || "").toLowerCase();
  const isIncoming = actualType === "incoming";
  const displayBadge = badge || type || "Tour";

  const locations = tour ? getTourLocationsList(tour) : [];
  const availability = tour ? evaluateTourAvailability(tour.offerConfig) : { isOpen: true, statusLabel: "Disponibile" };
  const hasDifficulty = Boolean(tour?.offerConfig?.enable_difficulty && tour.offerConfig.difficulty);

  return (
    <div className="group relative flex h-full flex-col overflow-hidden rounded-2xl bg-white shadow-lg transition-all duration-500 ease-in-out hover:-translate-y-2 hover:shadow-2xl">
      {/* Image container: h-64 */}
      <div className="relative h-64 w-full overflow-hidden bg-slate-200">
        <Image
          src={image}
          alt={title}
          fill
          priority={priority}
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-110"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/15 to-transparent" />

        {/* Type badge (top-left) */}
        <div
          className={`absolute left-4 top-4 rounded-full px-3 py-1 text-xs sm:text-sm font-semibold text-white shadow-sm ${
            isIncoming ? "bg-gradient-cool" : "bg-gradient-warm"
          }`}
        >
          {displayBadge}
        </div>

        {/* Price badge (top-right) */}
        {formattedPrice ? (
          <div className="absolute right-4 top-4 rounded-full bg-white/95 px-3.5 py-1.5 backdrop-blur-sm shadow-sm">
            <span className="font-bold text-[#E6A532] text-sm sm:text-base">{formattedPrice}</span>
          </div>
        ) : null}

        {/* Bottom image strip: Location pills + Closed / Star Rating */}
        {(locations.length > 0 || !availability.isOpen || hasDifficulty) && (
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
            {locations.length > 0 ? (
              <div className="inline-flex items-center gap-1 rounded-full bg-black/55 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold text-white truncate max-w-[65%]">
                <MapPinIcon className="h-3 w-3 text-[#E6A532] shrink-0" />
                <span className="truncate">{locations.slice(0, 2).join(", ")}</span>
              </div>
            ) : (
              <span />
            )}

            {!availability.isOpen ? (
              <span className="rounded-full bg-rose-600/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white shadow">
                Chiusa
              </span>
            ) : hasDifficulty && tour?.offerConfig ? (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-black/55 backdrop-blur-md px-2.5 py-1 text-[11px] font-bold text-white"
                title={`Difficoltà ${tour.offerConfig.difficulty}/5`}
              >
                <StarIcon className="h-3 w-3 text-[#E6A532]" />
                <span>{tour.offerConfig.difficulty}/5</span>
              </span>
            ) : null}
          </div>
        )}
      </div>

      {/* Card body */}
      <div className="flex flex-1 flex-col p-6">
        <h3 className="mb-3 text-xl font-bold text-gray-800 line-clamp-2 leading-snug">
          {title}
        </h3>

        {description ? (
          <p className="mb-6 flex-1 text-sm leading-relaxed text-gray-600 line-clamp-2">
            {description}
          </p>
        ) : (
          <div className="mb-6 flex-1" />
        )}

        {/* Action buttons: dual pill buttons */}
        <div className="mt-auto flex space-x-3">
          <Link
            href={detailsHref}
            className="flex-1 inline-flex items-center justify-center rounded-full bg-gradient-cool px-4 py-3 text-center text-sm font-semibold text-white shadow-sm transition-all duration-300 hover:scale-105 hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E5F]"
          >
            <EyeIcon className="mr-2 h-4 w-4" />
            <span>{detailsLabel}</span>
          </Link>

          {availability.isOpen ? (
            <Link
              href={bookHref}
              className="flex-1 inline-flex items-center justify-center rounded-full bg-gradient-warm px-4 py-3 text-center text-sm font-semibold text-white shadow-sm transition-all duration-300 hover:scale-105 hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E6A532]"
            >
              <CalendarIcon className="mr-2 h-4 w-4" />
              <span>{bookLabel}</span>
            </Link>
          ) : (
            <Link
              href={detailsHref}
              className="flex-1 inline-flex items-center justify-center rounded-full bg-slate-200 px-4 py-3 text-center text-sm font-semibold text-slate-600 transition-all duration-300 hover:bg-slate-300"
            >
              <span>Non disponibile</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
