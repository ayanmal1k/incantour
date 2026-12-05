import { ExternalLinkIcon, MapPinIcon } from "@/components/ui/icons";

type TourLocationMapProps = {
  address?: string;
  lat?: number | null;
  lng?: number | null;
  tourTitle?: string;
};

export function TourLocationMap({
  address,
  lat,
  lng,
  tourTitle = "Tour IncanTour",
}: TourLocationMapProps) {
  const hasCoords = typeof lat === "number" && !Number.isNaN(lat) && typeof lng === "number" && !Number.isNaN(lng);
  const query = hasCoords ? `${lat},${lng}` : (address || "").trim();

  if (!query) return null;

  const embedUrl = `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=14&output=embed`;
  const externalUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

  return (
    <div className="rounded-2xl bg-white p-6 sm:p-8 shadow-[0_10px_30px_rgba(0,0,0,0.06)] border border-slate-100">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E6A532] text-white shadow-sm">
            <MapPinIcon className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold uppercase tracking-wide text-[#E6A532]">
              Location &amp; Posizione
            </h2>
            {address && (
              <p className="text-sm text-slate-600 font-medium">{address}</p>
            )}
          </div>
        </div>

        <a
          href={externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#1B5E5F] hover:text-[#E6A532] transition-colors shrink-0"
        >
          <span>Apri su Google Maps</span>
          <ExternalLinkIcon className="h-4 w-4" />
        </a>
      </div>

      <div className="h-[320px] sm:h-[360px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
        <iframe
          src={embedUrl}
          width="100%"
          height="100%"
          style={{ border: 0 }}
          allowFullScreen={false}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          title={`Mappa Google per ${tourTitle}`}
          className="h-full w-full"
        />
      </div>
    </div>
  );
}
