import { TourCarousel } from "@/components/tours/tour-carousel";
import { TourLocationMap } from "@/components/tours/tour-location-map";
import {
  BarChartIcon,
  CalendarIcon,
  CheckIcon,
  ClockIcon,
  InfoIcon,
  LanguagesIcon,
  RepeatIcon,
  SparklesIcon,
  StarIcon,
  ThumbsUpIcon,
  UsersIcon,
  XCircleIcon,
} from "@/components/ui/icons";
import {
  formatDurationHours,
  formatItalianDate,
  getParticipantBounds,
  getTourShortDescription,
} from "@/lib/tours/availability";
import type { Tour } from "@/lib/wordpress/types";

type TourDetailContentProps = {
  tour: Tour;
};

function SectionHeading({
  title,
  variant = "orange",
  icon,
}: {
  title: string;
  variant?: "orange" | "teal" | "muted";
  icon: React.ReactNode;
}) {
  const badgeColor =
    variant === "teal"
      ? "bg-[#1B5E5F]"
      : variant === "muted"
        ? "bg-slate-500"
        : "bg-[#E6A532]";
  const textColor =
    variant === "teal"
      ? "text-[#1B5E5F]"
      : variant === "muted"
        ? "text-slate-700"
        : "text-[#E6A532]";

  return (
    <div className="flex items-center gap-3 pb-4 mb-6 border-b border-slate-200">
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-sm ${badgeColor}`}
      >
        {icon}
      </div>
      <h2 className={`text-lg sm:text-xl font-extrabold uppercase tracking-wide ${textColor}`}>
        {title}
      </h2>
    </div>
  );
}

export function TourDetailContent({ tour }: TourDetailContentProps) {
  const cfg = tour.offerConfig;
  const title = tour.title?.rendered
    ? tour.title.rendered.replace(/<[^>]*>?/gm, "").trim()
    : "Tour IncanTour";

  const durationLabel = formatDurationHours(
    cfg.duration_hours,
    tour.acf?.Duration ? String(tour.acf.Duration) : undefined
  );
  const participantBounds = getParticipantBounds(cfg);
  const shortDesc = getTourShortDescription(tour);
  const hasValidityDates = Boolean(cfg.valid_from || cfg.valid_to);
  const hasStats =
    participantBounds.enabled ||
    cfg.enable_difficulty ||
    Boolean(durationLabel) ||
    Boolean(cfg.schedule_label) ||
    hasValidityDates;

  const programHtml = cfg.program?.trim() || tour.sanitizedContent?.trim() || "";
  const hasDistinctBoth =
    Boolean(cfg.program?.trim()) &&
    Boolean(tour.sanitizedContent?.trim()) &&
    cfg.program?.trim() !== tour.sanitizedContent?.trim();

  return (
    <div className="space-y-8">
      {/* 1. Conditional Photo Carousel (2-up desktop / 1-up mobile) */}
      {cfg.enable_gallery && cfg.gallery.length > 0 && (
        <TourCarousel images={cfg.gallery} tourTitle={title} />
      )}

      {/* 2. Info Generali & Programma dell'Offerta */}
      <div className="rounded-2xl bg-white p-6 sm:p-8 shadow-[0_10px_30px_rgba(0,0,0,0.06)] border border-slate-100">
        <SectionHeading
          title="Info Generali"
          variant="orange"
          icon={<InfoIcon className="h-5 w-5" />}
        />

        {cfg.subtitle && (
          <p className="mb-4 text-lg sm:text-xl font-semibold text-[#1B5E5F]">
            {cfg.subtitle}
          </p>
        )}

        {shortDesc && (
          <p className="mb-6 rounded-xl bg-amber-50/60 border border-amber-200/70 px-4 py-3 text-sm sm:text-base font-medium text-slate-700 leading-relaxed">
            {shortDesc}
          </p>
        )}

        {hasDistinctBoth ? (
          <div className="space-y-8">
            <div
              className="tour-details-prose prose prose-slate max-w-none text-base sm:text-lg leading-relaxed text-slate-700 prose-headings:text-[#1B5E5F] prose-headings:font-bold prose-p:mb-4 prose-a:text-[#E6A532] prose-strong:text-slate-900"
              dangerouslySetInnerHTML={{ __html: tour.sanitizedContent }}
            />
            <div className="pt-6 border-t border-slate-100">
              <h3 className="text-lg sm:text-xl font-bold text-[#1B5E5F] mb-4">
                Programma dell&apos;Offerta
              </h3>
              <div
                className="tour-details-prose prose prose-slate max-w-none text-base sm:text-lg leading-relaxed text-slate-700 prose-headings:text-[#1B5E5F] prose-headings:font-bold prose-p:mb-4 prose-a:text-[#E6A532] prose-strong:text-slate-900"
                dangerouslySetInnerHTML={{ __html: cfg.program || "" }}
              />
            </div>
          </div>
        ) : programHtml ? (
          <div
            className="tour-details-prose prose prose-slate max-w-none text-base sm:text-lg leading-relaxed text-slate-700 prose-headings:text-[#1B5E5F] prose-headings:font-bold prose-headings:mt-8 prose-headings:mb-4 prose-p:mb-5 prose-a:text-[#E6A532] prose-strong:text-slate-900 prose-li:my-1.5 prose-hr:border-none prose-hr:h-6 prose-hr:my-0 [&_figure]:my-9 [&_figure]:block [&_img]:my-9 [&_img]:block [&_img]:rounded-2xl [&_p:has(img)]:my-9"
            dangerouslySetInnerHTML={{ __html: programHtml }}
          />
        ) : !shortDesc ? (
          <p className="text-slate-500 italic">
            Nessuna descrizione dettagliata disponibile per questo tour.
          </p>
        ) : null}

        {/* Active Languages */}
        {cfg.languages.length > 0 && (
          <div className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 mr-1">
              <LanguagesIcon className="h-4 w-4 text-[#1B5E5F]" />
              <span>Lingue disponibili:</span>
            </div>
            {cfg.languages.map((lang) => (
              <span
                key={lang}
                className="rounded-full bg-teal-50 border border-teal-200/70 px-3 py-1 text-xs font-semibold text-[#1B5E5F]"
              >
                {lang}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 3. Quick Stats Strip (Reference 5-Column Layout) */}
      {hasStats && (
        <div className="rounded-2xl bg-white p-6 shadow-[0_10px_30px_rgba(0,0,0,0.06)] border border-slate-100">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
            {participantBounds.enabled && (
              <div className="flex flex-col items-center text-center pt-2 sm:pt-0">
                <UsersIcon className="h-8 w-8 text-[#1B5E5F] mb-2" />
                <span className="text-sm font-bold text-[#E6A532]">Partecipanti</span>
                <span className="mt-1 text-sm font-bold text-slate-900">
                  Min {participantBounds.min} - Max {participantBounds.max}
                </span>
              </div>
            )}

            {cfg.enable_difficulty && (
              <div className="flex flex-col items-center text-center pt-4 sm:pt-0 sm:pl-4">
                <BarChartIcon className="h-8 w-8 text-[#1B5E5F] mb-2" />
                <span className="text-sm font-bold text-[#E6A532]">Difficoltà</span>
                <div
                  className="mt-1.5 flex items-center gap-0.5"
                  aria-label={`Difficoltà: ${cfg.difficulty} su 5`}
                >
                  {[1, 2, 3, 4, 5].map((star) => (
                    <StarIcon
                      key={star}
                      className={`h-4 w-4 ${
                        star <= cfg.difficulty ? "text-[#E6A532]" : "text-slate-200"
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}

            {durationLabel && (
              <div className="flex flex-col items-center text-center pt-4 sm:pt-0 sm:pl-4">
                <ClockIcon className="h-8 w-8 text-[#1B5E5F] mb-2" />
                <span className="text-sm font-bold text-[#E6A532]">Durata</span>
                <span className="mt-1 text-sm font-bold text-slate-900">{durationLabel}</span>
              </div>
            )}

            {cfg.schedule_label && (
              <div className="flex flex-col items-center text-center pt-4 sm:pt-0 sm:pl-4">
                <RepeatIcon className="h-8 w-8 text-[#1B5E5F] mb-2" />
                <span className="text-sm font-bold text-[#E6A532]">Quando</span>
                <span className="mt-1 text-sm font-bold text-slate-900">{cfg.schedule_label}</span>
              </div>
            )}

            {hasValidityDates && (
              <div className="flex flex-col items-center text-center pt-4 sm:pt-0 sm:pl-4">
                <CalendarIcon className="h-8 w-8 text-[#1B5E5F] mb-2" />
                <span className="text-sm font-bold text-[#E6A532]">Periodo</span>
                <div className="mt-1 text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                  {cfg.valid_from && <div>Dal {formatItalianDate(cfg.valid_from)}</div>}
                  {cfg.valid_to && <div>Al {formatItalianDate(cfg.valid_to)}</div>}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. Conditional: Linee Guida e Consigli di Viaggio */}
      {cfg.enable_guidelines && cfg.guidelines.length > 0 && (
        <div className="rounded-2xl bg-white p-6 sm:p-8 shadow-[0_10px_30px_rgba(0,0,0,0.06)] border border-slate-100">
          <SectionHeading
            title="Linee Guida e Consigli di Viaggio"
            variant="orange"
            icon={<InfoIcon className="h-5 w-5" />}
          />
          <ul className="list-disc pl-5 space-y-3 text-sm sm:text-base text-slate-700 leading-relaxed marker:text-[#E6A532]">
            {cfg.guidelines.map((item, idx) => (
              <li key={idx}>
                {item.title && <strong className="text-slate-900">{item.title}: </strong>}
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 5. Conditional: Cosa è Incluso */}
      {cfg.enable_included && cfg.included.length > 0 && (
        <div className="rounded-2xl bg-white p-6 sm:p-8 shadow-[0_10px_30px_rgba(0,0,0,0.06)] border border-slate-100">
          <SectionHeading
            title="Cosa è Incluso"
            variant="orange"
            icon={<CheckIcon className="h-5 w-5" />}
          />
          <ul className="space-y-3.5">
            {cfg.included.map((item, idx) => (
              <li key={idx} className="flex items-start gap-3 text-sm sm:text-base text-slate-700 leading-relaxed">
                <ThumbsUpIcon className="h-5 w-5 text-[#E6A532] shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 6. Conditional: Cosa Non è Incluso */}
      {cfg.enable_not_included && cfg.not_included.length > 0 && (
        <div className="rounded-2xl bg-white p-6 sm:p-8 shadow-[0_10px_30px_rgba(0,0,0,0.06)] border border-slate-100">
          <SectionHeading
            title="Cosa Non è Incluso"
            variant="muted"
            icon={<XCircleIcon className="h-5 w-5" />}
          />
          <ul className="space-y-3">
            {cfg.not_included.map((item, idx) => (
              <li key={idx} className="flex items-start gap-3 text-sm sm:text-base text-slate-700 leading-relaxed">
                <XCircleIcon className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 7. Conditional: Google Map Location */}
      {cfg.enable_map && (
        <TourLocationMap
          address={cfg.map_address}
          lat={cfg.map_lat}
          lng={cfg.map_lng}
          tourTitle={title}
        />
      )}

      {/* 8. Conditional: Servizi Aggiuntivi Su Richiesta */}
      {cfg.enable_extras && cfg.extra_services.length > 0 && (
        <div className="rounded-2xl bg-white p-6 sm:p-8 shadow-[0_10px_30px_rgba(0,0,0,0.06)] border border-slate-100">
          <SectionHeading
            title="Servizi Aggiuntivi Su Richiesta"
            variant="teal"
            icon={<SparklesIcon className="h-5 w-5" />}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {cfg.extra_services.map((srv) => (
              <div
                key={srv.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#1B5E5F]">{srv.title}</h3>
                  {srv.description && (
                    <p className="mt-1 text-xs sm:text-sm text-slate-600">{srv.description}</p>
                  )}
                </div>
                <div className="mt-3 pt-2 border-t border-slate-200/70 flex items-center justify-between text-xs font-bold">
                  <span className="text-slate-500 uppercase tracking-wider">Supplemento</span>
                  <span className="text-[#E6A532]">
                    {srv.price > 0
                      ? `+ ${srv.price.toLocaleString("de-DE", { style: "currency", currency: "EUR" })}`
                      : "Su richiesta"}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Puoi selezionare uno o più servizi aggiuntivi direttamente nel pannello &ldquo;Prenota Ora&rdquo; o in fase di checkout.
          </p>
        </div>
      )}
    </div>
  );
}
