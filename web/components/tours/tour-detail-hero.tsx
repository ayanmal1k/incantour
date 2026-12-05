import Image from "next/image";
import Link from "next/link";

import { ClockIcon, MapPinIcon } from "@/components/ui/icons";
import {
  evaluateTourAvailability,
  formatDurationHours,
  getTourLocationsList,
} from "@/lib/tours/availability";
import type { Tour } from "@/lib/wordpress/types";

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>?/gm, "").trim();
}

function formatPrice(price?: string | number): string {
  if (price === undefined || price === null || price === "") return "";
  const num = typeof price === "number" ? price : parseFloat(String(price).replace(",", "."));
  if (isNaN(num)) return String(price);
  return num.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
}

type TourDetailHeroProps = {
  tour: Tour;
};

export function TourDetailHero({ tour }: TourDetailHeroProps) {
  const title = tour.title?.rendered ? stripHtml(tour.title.rendered) : "Dettaglio Tour";
  const subtitle = tour.offerConfig?.subtitle?.trim() || "";
  const image = tour.featuredImageUrl || "/assets/images/viaggi.jpg";
  const formattedPrice = formatPrice(tour.acf?.Price);
  const locations = getTourLocationsList(tour);
  const durationLabel = formatDurationHours(
    tour.offerConfig?.duration_hours,
    tour.acf?.Duration ? String(tour.acf.Duration) : undefined
  );
  const type = tour.acf?.type ? String(tour.acf.type) : "Tour";
  const category = tour.acf?.category ? String(tour.acf.category).trim() : "";
  const isIncoming = type.toLowerCase() === "incoming";
  const availability = evaluateTourAvailability(tour.offerConfig);

  return (
    <div className="relative min-h-[480px] h-[62vh] w-full overflow-hidden rounded-b-[30px] shadow-lg">
      {/* Background Image */}
      <Image
        src={image}
        alt={title}
        fill
        priority
        sizes="100vw"
        className="object-cover"
      />

      {/* Legacy-matching subtle overlay to keep image bright and visible */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-black/15 pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-tr from-[#1B5E5F]/35 via-transparent to-[#E6A532]/20 pointer-events-none" />

      {/* Content Container */}
      <div className="container relative z-10 mx-auto flex h-full flex-col justify-between px-6 pb-12 pt-28">
        {/* Breadcrumb Navigation */}
        <nav aria-label="Breadcrumb" className="text-sm font-medium text-white/85">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <Link href="/" className="hover:text-[#E6A532] transition-colors">
                Home
              </Link>
            </li>
            <li>/</li>
            <li>
              <Link href="/tours" className="hover:text-[#E6A532] transition-colors">
                I Nostri Tour
              </Link>
            </li>
            <li>/</li>
            <li className="text-[#E6A532] font-semibold truncate max-w-xs sm:max-w-md">
              {title}
            </li>
          </ol>
        </nav>

        {/* Hero Title & Meta */}
        <div>
          {/* Category, Type & Availability Badges */}
          <div className="mb-4 flex flex-wrap items-center gap-2.5">
            {category && (
              <span className="rounded-full bg-black/45 backdrop-blur-md border border-white/25 px-4 py-1.5 text-xs sm:text-sm font-bold uppercase tracking-wider text-[#E6A532]">
                {category}
              </span>
            )}
            <span
              className={`rounded-full px-4 py-1.5 text-xs sm:text-sm font-bold uppercase tracking-wider text-white shadow-md ${
                isIncoming ? "bg-gradient-cool" : "bg-gradient-warm"
              }`}
            >
              {type}
            </span>
            {!availability.isOpen && (
              <span className="rounded-full bg-rose-600/90 backdrop-blur-md px-4 py-1.5 text-xs sm:text-sm font-bold uppercase tracking-wider text-white shadow-md">
                {availability.statusLabel}
              </span>
            )}
          </div>

          <h1 className="mb-3 text-3xl font-extrabold tracking-tight text-gradient-hero sm:text-4xl lg:text-5xl max-w-4xl leading-tight">
            {title}
          </h1>

          {subtitle && (
            <p className="mb-5 max-w-3xl text-base sm:text-lg lg:text-xl font-normal text-white/95 drop-shadow">
              {subtitle}
            </p>
          )}

          {/* Metadata Badges */}
          <div className="mt-4 flex flex-wrap items-center gap-3 sm:gap-4 text-white">
            {formattedPrice && (
              <div className="flex items-center rounded-full bg-white/20 backdrop-blur-md border border-white/30 px-5 py-2 text-xl sm:text-2xl font-bold text-[#E6A532] shadow-sm">
                <span>{formattedPrice}</span>
              </div>
            )}

            {durationLabel && (
              <div className="flex items-center gap-2 rounded-full bg-white/15 backdrop-blur-md border border-white/25 px-4 py-2 text-sm sm:text-base font-medium shadow-sm">
                <ClockIcon className="h-4 w-4 text-[#E6A532]" />
                <span>{durationLabel}</span>
              </div>
            )}

            {locations.map((loc) => (
              <div
                key={loc}
                className="flex items-center gap-2 rounded-full bg-white/15 backdrop-blur-md border border-white/25 px-4 py-2 text-sm sm:text-base font-medium shadow-sm"
              >
                <MapPinIcon className="h-4 w-4 text-[#E6A532]" />
                <span>{loc}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
