"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";

import {
  CalendarIcon,
  CheckIcon,
  LanguagesIcon,
  MinusIcon,
  PlusIcon,
  TicketOffIcon,
  WhatsAppIcon,
} from "@/components/ui/icons";
import {
  evaluateTourAvailability,
  formatItalianDate,
  getBookingDateBounds,
  getParticipantBounds,
} from "@/lib/tours/availability";
import type { Tour, TourOfferConfig } from "@/lib/wordpress/types";

const WORDPRESS_BASE = (
  process.env.NEXT_PUBLIC_WORDPRESS_URL || "https://staging.incantour.it/wordpress"
).replace(/\/$/, "");

function parseBasePrice(price?: string | number): number {
  if (price === undefined || price === null || price === "") return 0;
  const num = typeof price === "number" ? price : parseFloat(String(price).replace(",", "."));
  return isNaN(num) ? 0 : num;
}

function formatCurrency(amount: number): string {
  return amount.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>?/gm, "").trim();
}

type TourBookingCardProps = {
  tour: Tour;
  className?: string;
};

export function TourBookingCard({ tour, className = "" }: TourBookingCardProps) {
  const quantityInputId = useId();
  const dateInputId = useId();
  const langSelectId = useId();

  const [liveConfig, setLiveConfig] = useState<TourOfferConfig>(tour.offerConfig);
  const [liveBasePrice, setLiveBasePrice] = useState<number>(() => parseBasePrice(tour.acf?.Price));

  // Sync live availability & pricing from WordPress so static pages never go stale
  useEffect(() => {
    let active = true;
    async function syncAvailability() {
      try {
        const res = await fetch(
          `${WORDPRESS_BASE}/wp-json/incantour/v1/package-availability/${tour.id}`,
          { headers: { Accept: "application/json" } }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (!active || !data || data.id !== tour.id) return;

        if (typeof data.price === "number" && !Number.isNaN(data.price)) {
          setLiveBasePrice(data.price);
        }
        setLiveConfig((prev) => ({
          ...prev,
          offer_status: data.offer_status ?? prev.offer_status,
          valid_from: typeof data.valid_from === "string" ? data.valid_from : prev.valid_from,
          valid_to: typeof data.valid_to === "string" ? data.valid_to : prev.valid_to,
          enable_participants:
            typeof data.enable_participants === "boolean"
              ? data.enable_participants
              : prev.enable_participants,
          min_participants: Number(data.min_participants) || prev.min_participants,
          max_participants: Number(data.max_participants) || prev.max_participants,
          languages: Array.isArray(data.languages) ? data.languages : prev.languages,
          extra_services: Array.isArray(data.extra_services)
            ? data.extra_services
            : prev.extra_services,
        }));
      } catch {
        // Silent fallback to pre-rendered build config
      }
    }
    syncAvailability();
    return () => {
      active = false;
    };
  }, [tour.id]);

  const availability = useMemo(() => evaluateTourAvailability(liveConfig), [liveConfig]);
  const participantBounds = useMemo(() => getParticipantBounds(liveConfig), [liveConfig]);
  const dateBounds = useMemo(() => getBookingDateBounds(liveConfig), [liveConfig]);

  const [rawQuantity, setRawQuantity] = useState<number>(participantBounds.min);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [rawLanguage, setRawLanguage] = useState<string>(liveConfig.languages?.[0] || "");
  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>([]);

  // Derived clamped quantity & language without extra effects
  const quantity = Math.min(participantBounds.max, Math.max(participantBounds.min, rawQuantity));
  const selectedLanguage =
    rawLanguage && liveConfig.languages.includes(rawLanguage)
      ? rawLanguage
      : liveConfig.languages?.[0] || "";

  const title = tour.title?.rendered ? stripHtml(tour.title.rendered) : "Tour";

  const selectedExtrasTotal = useMemo(() => {
    if (!liveConfig.enable_extras || liveConfig.extra_services.length === 0) return 0;
    return liveConfig.extra_services
      .filter((s) => selectedExtraIds.includes(s.id))
      .reduce((sum, s) => sum + (Number(s.price) || 0), 0);
  }, [liveConfig.enable_extras, liveConfig.extra_services, selectedExtraIds]);

  const totalPrice = liveBasePrice * quantity + selectedExtrasTotal;

  const handleToggleExtra = (id: string) => {
    setSelectedExtraIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleDecrement = () => {
    setRawQuantity(Math.max(participantBounds.min, quantity - 1));
  };

  const handleIncrement = () => {
    setRawQuantity(Math.min(participantBounds.max, quantity + 1));
  };

  const bookingParams = new URLSearchParams({
    tour: String(tour.id),
    quantity: String(quantity),
    price: liveBasePrice.toFixed(2),
  });
  if (selectedDate) bookingParams.set("date", selectedDate);
  if (selectedLanguage) bookingParams.set("lang", selectedLanguage);
  if (selectedExtraIds.length > 0) bookingParams.set("extras", selectedExtraIds.join(","));

  const bookingUrl = `/prenota?${bookingParams.toString()}`;
  const whatsappUrl = `https://wa.me/393384357143?text=${encodeURIComponent(
    `Salve IncanTour, vorrei richiedere informazioni e disponibilità per il tour: "${title}" (ID: ${tour.id}).`
  )}`;

  return (
    <div
      className={`rounded-2xl bg-white p-6 sm:p-8 shadow-[0_12px_35px_rgba(0,0,0,0.08)] border border-slate-100 ${className}`}
    >
      {/* Header */}
      <div className="text-center pb-6 border-b border-slate-100">
        <span className="text-xs uppercase tracking-wider font-bold text-[#1B5E5F]">
          Prenota Ora
        </span>
        <div className="mt-1 flex items-baseline justify-center gap-1">
          <span className="text-4xl sm:text-5xl font-extrabold text-[#E6A532] tracking-tight">
            {liveBasePrice > 0 ? formatCurrency(liveBasePrice) : "Su richiesta"}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-500 font-medium">
          Quota per persona • Tasse e assicurazione base incluse
        </p>
      </div>

      {!availability.isOpen ? (
        <div className="py-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-500 border border-rose-200/70">
            <TicketOffIcon className="h-8 w-8" />
          </div>
          <div>
            <h3 className="text-lg font-extrabold uppercase tracking-tight text-slate-800">
              Offerta Attualmente Non Disponibile
            </h3>
            <p className="mt-1.5 text-sm text-slate-500 leading-relaxed">
              {availability.reason === "not_yet_started" && liveConfig.valid_from
                ? `Le prenotazioni apriranno dal ${formatItalianDate(liveConfig.valid_from)}.`
                : availability.reason === "expired" && liveConfig.valid_to
                  ? `Il periodo di attivazione si è concluso il ${formatItalianDate(liveConfig.valid_to)}.`
                  : "Questa esperienza è momentaneamente sospesa o esaurita. Contattaci su WhatsApp per verificare riaperture o alternative su misura."}
            </p>
          </div>
          <div className="pt-2">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-emerald-600 py-3.5 px-6 text-center text-sm font-bold text-white shadow-md transition hover:bg-emerald-700"
            >
              <WhatsAppIcon className="h-4 w-4" />
              <span>Chiedi disponibilità su WhatsApp</span>
            </a>
          </div>
        </div>
      ) : (
        <>
          <div className="py-6 border-b border-slate-100 space-y-5">
            <div>
              <label htmlFor={dateInputId} className="block text-sm font-bold text-slate-800 mb-1.5">
                Data Desiderata
              </label>
              <input
                id={dateInputId}
                type="date"
                min={dateBounds.minDate}
                max={dateBounds.maxDate}
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-[#E6A532] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E6A532]/20"
              />
              {(liveConfig.valid_from || liveConfig.valid_to) && (
                <span className="mt-1 block text-[11px] text-slate-500">
                  Validità:{" "}
                  {liveConfig.valid_from ? `dal ${formatItalianDate(liveConfig.valid_from)} ` : ""}
                  {liveConfig.valid_to ? `al ${formatItalianDate(liveConfig.valid_to)}` : ""}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between">
              <div>
                <label htmlFor={quantityInputId} className="block text-sm font-bold text-slate-800">
                  Numero Viaggiatori
                </label>
                <span className="text-xs text-slate-500">
                  Da {participantBounds.min} a {participantBounds.max} persone
                </span>
              </div>
              <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1.5 shadow-inner">
                <button
                  type="button"
                  onClick={handleDecrement}
                  disabled={quantity <= participantBounds.min}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-slate-700 shadow-sm transition hover:bg-slate-100 hover:text-[#E6A532] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                  aria-label="Riduci partecipanti"
                >
                  <MinusIcon className="h-4 w-4" />
                </button>
                <input
                  id={quantityInputId}
                  type="number"
                  value={quantity}
                  readOnly
                  aria-label="Numero di partecipanti"
                  className="w-12 text-center text-base font-bold text-slate-900 bg-transparent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleIncrement}
                  disabled={quantity >= participantBounds.max}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-slate-700 shadow-sm transition hover:bg-slate-100 hover:text-[#E6A532] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                  aria-label="Aumenta partecipanti"
                >
                  <PlusIcon className="h-4 w-4" />
                </button>
              </div>
            </div>

            {liveConfig.languages.length > 0 && (
              <div>
                <label
                  htmlFor={langSelectId}
                  className="flex items-center gap-1.5 text-sm font-bold text-slate-800 mb-1.5"
                >
                  <LanguagesIcon className="h-4 w-4 text-[#1B5E5F]" />
                  <span>Lingua dell&apos;Esperienza</span>
                </label>
                <select
                  id={langSelectId}
                  value={selectedLanguage}
                  onChange={(e) => setRawLanguage(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-[#E6A532] focus:bg-white focus:outline-none"
                >
                  {liveConfig.languages.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {liveConfig.enable_extras && liveConfig.extra_services.length > 0 && (
              <div className="space-y-2 pt-1">
                <span className="block text-sm font-bold text-slate-800">
                  Servizi Aggiuntivi
                </span>
                <div className="space-y-2">
                  {liveConfig.extra_services.map((srv) => {
                    const checked = selectedExtraIds.includes(srv.id);
                    return (
                      <label
                        key={srv.id}
                        className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-xs cursor-pointer transition ${
                          checked
                            ? "border-[#E6A532] bg-amber-50/70"
                            : "border-slate-200 bg-slate-50/60 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleExtra(srv.id)}
                            className="mt-0.5 rounded border-slate-300 text-[#E6A532] focus:ring-[#E6A532]"
                          />
                          <div>
                            <span className="font-bold text-slate-800 block">{srv.title}</span>
                            {srv.description && (
                              <span className="text-[11px] text-slate-500">{srv.description}</span>
                            )}
                          </div>
                        </div>
                        <span className="font-bold text-[#1B5E5F] shrink-0">
                          {srv.price > 0 ? `+${formatCurrency(srv.price)}` : "Su richiesta"}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {(liveBasePrice > 0 || selectedExtrasTotal > 0) && (
              <div className="flex items-center justify-between rounded-xl bg-slate-50 p-4 border border-slate-100">
                <span className="text-sm font-semibold text-slate-700">Prezzo Totale:</span>
                <div className="text-right">
                  <span className="text-2xl font-extrabold text-[#1B5E5F]">
                    {formatCurrency(totalPrice)}
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    {quantity} {quantity === 1 ? "persona" : "persone"}
                    {selectedExtrasTotal > 0 ? " + servizi extra" : ""}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="pt-6 space-y-3">
            <Link
              href={bookingUrl}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-full bg-gradient-warm py-4 px-6 text-center text-base font-bold text-white shadow-gold transition-all duration-300 hover:scale-[1.02] hover:shadow-xl focus:outline-none focus:ring-4 focus:ring-[#E6A532]/25"
            >
              <CalendarIcon className="h-5 w-5" />
              <span>Prenota Ora</span>
            </Link>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 py-3.5 px-6 text-center text-xs sm:text-sm font-bold text-emerald-800 transition hover:bg-emerald-100 focus:outline-none"
            >
              <WhatsAppIcon className="h-4 w-4 text-emerald-600" />
              <span>Chiedi su WhatsApp</span>
            </a>
          </div>
        </>
      )}

      <div className="mt-6 pt-6 border-t border-slate-100 space-y-2.5 text-xs text-slate-600">
        <div className="flex items-center gap-2.5">
          <CheckIcon className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>Assistenza concierge H/24 prima e durante il viaggio</span>
        </div>
        <div className="flex items-center gap-2.5">
          <CheckIcon className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>Polizza RC Lloyd&apos;s Insurance inclusa</span>
        </div>
        <div className="flex items-center gap-2.5">
          <CheckIcon className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>Tour Operator autorizzato - Associato ADVunite</span>
        </div>
      </div>
    </div>
  );
}
