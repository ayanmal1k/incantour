"use client";

import React, { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams, type ReadonlyURLSearchParams } from "next/navigation";
import { loadStripe, type Stripe, type StripeCardElement } from "@stripe/stripe-js";

import {
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CreditCardIcon,
  LanguagesIcon,
  Loader2Icon,
  LockIcon,
  MapPinIcon,
  PaperPlaneIcon,
  SparklesIcon,
  TagIcon,
  TicketOffIcon,
  UsersIcon,
} from "@/components/ui/icons";
import { submitForm } from "@/lib/forms/client-submit";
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

const DEFAULT_STRIPE_PK =
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
  "pk_test_51RVXZXFPmwPC3P8RSZjIH3RirILDMSAgkBXSqhABVtv3EANp2MKXG42lPgIKeHXBT13YcjXIb43Lo95kIUtYwSDN00FcUKJejv";

interface BookingFormProps {
  initialTours: Tour[];
  initialTourId?: string;
  initialQuantity?: number;
  initialPrice?: number;
}

interface FormErrors {
  name?: string;
  email?: string;
  tour?: string;
  date?: string;
  quantity?: string;
}

const emptySubscribe = () => () => {};

function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export function BookingForm(props: BookingFormProps) {
  const searchParams = useSearchParams();
  const isHydrated = useIsHydrated();
  const effectiveSearchParams = isHydrated ? searchParams : null;
  const key = effectiveSearchParams?.toString() || "default";
  return (
    <BookingFormInner
      key={key}
      {...props}
      searchParams={effectiveSearchParams}
      isHydrated={isHydrated}
    />
  );
}

function BookingFormInner({
  initialTours,
  initialTourId,
  initialQuantity,
  initialPrice,
  searchParams,
  isHydrated,
}: BookingFormProps & { searchParams: ReadonlyURLSearchParams | null; isHydrated: boolean }) {
  const formId = useId();

  const queryTour = searchParams?.get("tour") || initialTourId || "";
  const queryQuantityStr = searchParams?.get("quantity");
  const queryQuantity = queryQuantityStr ? parseInt(queryQuantityStr, 10) : initialQuantity;
  const queryDate = searchParams?.get("date") || "";
  const queryLang = searchParams?.get("lang") || "";
  const queryExtras = searchParams?.get("extras") || "";

  const initialSelectedTour = initialTours.find(
    (t) => String(t.id) === String(queryTour) || t.slug === String(queryTour)
  );

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    tourId: initialSelectedTour ? String(initialSelectedTour.id) : queryTour || "",
    date: queryDate,
    quantity: queryQuantity && queryQuantity > 0 ? queryQuantity : 1,
    language: queryLang || initialSelectedTour?.offerConfig.languages?.[0] || "",
    message: "",
    website: "",
  });

  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>(() =>
    queryExtras
      ? queryExtras
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : []
  );

  const [couponCode, setCouponCode] = useState("");
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [couponMessage, setCouponMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const [errors, setErrors] = useState<FormErrors>({});
  const [cardError, setCardError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccessOpen, setIsSuccessOpen] = useState(false);
  const [submittedData, setSubmittedData] = useState<{
    name: string;
    tourTitle: string;
    bookingRef?: string;
    paymentStatus?: string;
    total?: number;
  } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [openSections, setOpenSections] = useState({
    personal: true,
    tour: true,
    requirements: true,
    payment: true,
  });

  const [liveOverride, setLiveOverride] = useState<{
    tourId: number;
    price: number | null;
    config: Partial<TourOfferConfig>;
  } | null>(null);

  const [stripePublishableKey, setStripePublishableKey] = useState<string>(DEFAULT_STRIPE_PK);
  const [stripeInstance, setStripeInstance] = useState<Stripe | null>(null);
  const [stripeCardReady, setStripeCardReady] = useState(false);

  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const successModalCloseRef = useRef<HTMLButtonElement>(null);
  const cardMountRef = useRef<HTMLDivElement>(null);
  const cardElementRef = useRef<StripeCardElement | null>(null);

  // Fetch active Stripe Publishable Key from WordPress Settings
  useEffect(() => {
    let active = true;
    async function loadStripeConfig() {
      try {
        const res = await fetch(`${WORDPRESS_BASE}/wp-json/tourism/v1/stripe-config`);
        if (!res.ok) return;
        const data = await res.json();
        if (active && data?.publishable_key && typeof data.publishable_key === "string") {
          setStripePublishableKey(data.publishable_key);
        }
      } catch {
        // Keep default publishable key
      }
    }
    loadStripeConfig();
    return () => {
      active = false;
    };
  }, []);

  const selectedTour = initialTours.find(
    (t) => String(t.id) === String(formData.tourId) || t.slug === String(formData.tourId)
  );

  // Sync live availability/config for currently selected tour asynchronously
  useEffect(() => {
    if (!selectedTour?.id) return;

    let active = true;
    async function syncTourAvailability(id: number) {
      try {
        const res = await fetch(`${WORDPRESS_BASE}/wp-json/incantour/v1/package-availability/${id}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!active || !data || data.id !== id) return;

        setLiveOverride({
          tourId: id,
          price: typeof data.price === "number" && !Number.isNaN(data.price) ? data.price : null,
          config: {
            offer_status: data.offer_status,
            valid_from: data.valid_from,
            valid_to: data.valid_to,
            enable_participants: data.enable_participants,
            min_participants: data.min_participants,
            max_participants: data.max_participants,
            languages: Array.isArray(data.languages) ? data.languages : undefined,
            extra_services: Array.isArray(data.extra_services) ? data.extra_services : undefined,
          },
        });
      } catch {
        // Fallback silently to build-time config
      }
    }
    syncTourAvailability(selectedTour.id);
    return () => {
      active = false;
    };
  }, [selectedTour?.id]);

  const activeOverride =
    liveOverride && selectedTour && liveOverride.tourId === selectedTour.id ? liveOverride : null;

  const effectiveConfig = useMemo<TourOfferConfig | undefined>(() => {
    if (!selectedTour) return undefined;
    if (!activeOverride) return selectedTour.offerConfig;
    return {
      ...selectedTour.offerConfig,
      ...activeOverride.config,
      languages: activeOverride.config.languages ?? selectedTour.offerConfig.languages,
      extra_services:
        activeOverride.config.extra_services ?? selectedTour.offerConfig.extra_services,
    };
  }, [selectedTour, activeOverride]);

  const availability = useMemo(
    () =>
      effectiveConfig
        ? evaluateTourAvailability(effectiveConfig)
        : { isOpen: true, reason: "open", statusLabel: "Disponibile" },
    [effectiveConfig]
  );

  const participantBounds = useMemo(() => getParticipantBounds(effectiveConfig), [effectiveConfig]);
  const dateBounds = useMemo(() => getBookingDateBounds(effectiveConfig), [effectiveConfig]);

  // Derived clamped quantity and language without synchronous setState in useEffect
  const effectiveQuantity = selectedTour
    ? Math.min(participantBounds.max, Math.max(participantBounds.min, formData.quantity))
    : formData.quantity;

  const effectiveLanguages = useMemo(() => effectiveConfig?.languages ?? [], [effectiveConfig]);
  const effectiveLanguage =
    effectiveLanguages.length > 0
      ? effectiveLanguages.includes(formData.language)
        ? formData.language
        : effectiveLanguages[0]
      : "";

  const unitPrice = useMemo(() => {
    if (activeOverride?.price !== null && activeOverride?.price !== undefined && activeOverride.price >= 0) {
      return activeOverride.price;
    }
    if (selectedTour?.acf?.Price) {
      const parsed = parseFloat(String(selectedTour.acf.Price).replace(",", "."));
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
    if (initialPrice && initialPrice > 0) return initialPrice;
    return 0;
  }, [activeOverride, selectedTour, initialPrice]);

  const extraServices = useMemo(
    () => (effectiveConfig?.enable_extras ? effectiveConfig.extra_services : []),
    [effectiveConfig]
  );

  const extrasTotal = useMemo(() => {
    return extraServices
      .filter((s) => selectedExtraIds.includes(s.id))
      .reduce((sum, s) => sum + (Number(s.price) || 0), 0);
  }, [extraServices, selectedExtraIds]);

  const subtotal = unitPrice * effectiveQuantity + extrasTotal;
  const discountAmount = (subtotal * discountPercent) / 100;
  const finalTotal = Math.max(0, subtotal - discountAmount);
  const requiresCardPayment = finalTotal > 0;

  // Mount Stripe Card Element cleanly when key changes or required
  useEffect(() => {
    if (!stripePublishableKey || !requiresCardPayment) return;
    let mounted = true;
    let card: StripeCardElement | null = null;

    async function initStripe() {
      const stripe = await loadStripe(stripePublishableKey, { locale: "it" });
      if (!mounted || !stripe || !cardMountRef.current) return;

      setStripeInstance(stripe);
      const elements = stripe.elements();
      card = elements.create("card", {
        hidePostalCode: true,
        style: {
          base: {
            color: "#1e293b",
            fontFamily: "Poppins, system-ui, sans-serif",
            fontSmoothing: "antialiased",
            fontSize: "15px",
            "::placeholder": {
              color: "#94a3b8",
            },
          },
          invalid: {
            color: "#dc2626",
            iconColor: "#dc2626",
          },
        },
      });

      card.mount(cardMountRef.current);
      cardElementRef.current = card;
      setStripeCardReady(true);

      card.on("change", (event) => {
        if (event.error) {
          setCardError(event.error.message);
        } else {
          setCardError(null);
        }
      });
    }

    initStripe();

    return () => {
      mounted = false;
      setStripeCardReady(false);
      if (card) {
        card.destroy();
      }
      cardElementRef.current = null;
    };
  }, [stripePublishableKey, requiresCardPayment]);

  const toggleSection = (section: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const handleToggleExtra = (id: string) => {
    setSelectedExtraIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCouponApply = () => {
    const clean = couponCode.trim().toUpperCase();
    if (!clean) {
      setCouponMessage({ text: "Inserisci un codice promozionale.", isError: true });
      return;
    }
    if (clean === "SAVE20") {
      setDiscountPercent(20);
      setCouponMessage({ text: "Sconto del 20% applicato con successo!", isError: false });
    } else {
      setDiscountPercent(0);
      setCouponMessage({ text: "Codice coupon non valido o scaduto.", isError: true });
    }
  };

  const validate = (): boolean => {
    const newErrors: FormErrors = {};

    if (!formData.name.trim()) {
      newErrors.name = "Il nome e cognome sono obbligatori.";
    }
    if (!formData.email.trim()) {
      newErrors.email = "L'indirizzo email è obbligatorio.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      newErrors.email = "Inserisci un indirizzo email valido.";
    }
    if (!formData.tourId) {
      newErrors.tour = "Seleziona un tour per procedere con la prenotazione.";
    } else if (!availability.isOpen) {
      newErrors.tour = "Questo pacchetto non è attualmente disponibile per nuove prenotazioni.";
    }

    if (!formData.date) {
      newErrors.date = "Seleziona la data desiderata per il tour.";
    } else {
      if (dateBounds.minDate && formData.date < dateBounds.minDate) {
        newErrors.date = `La data deve essere pari o successiva al ${formatItalianDate(dateBounds.minDate)}.`;
      } else if (dateBounds.maxDate && formData.date > dateBounds.maxDate) {
        newErrors.date = `La data deve rientrare entro il ${formatItalianDate(dateBounds.maxDate)}.`;
      }
    }

    if (effectiveQuantity < participantBounds.min || effectiveQuantity > participantBounds.max) {
      newErrors.quantity = `Il numero di partecipanti deve essere compreso tra ${participantBounds.min} e ${participantBounds.max}.`;
    }

    setErrors(newErrors);

    if (Object.keys(newErrors).length > 0) {
      setTimeout(() => {
        errorSummaryRef.current?.focus();
      }, 50);
      return false;
    }

    return true;
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    if (name === "tourId") {
      setSelectedExtraIds([]);
      const nextTour = initialTours.find(
        (t) => String(t.id) === value || t.slug === value
      );
      const nextBounds = getParticipantBounds(nextTour?.offerConfig);
      setFormData((prev) => ({
        ...prev,
        tourId: value,
        quantity: Math.min(nextBounds.max, Math.max(nextBounds.min, prev.quantity)),
        language: nextTour?.offerConfig.languages?.[0] || "",
      }));
    } else {
      setFormData((prev) => ({
        ...prev,
        [name]: name === "quantity" ? Math.max(1, parseInt(value, 10) || 1) : value,
      }));
    }

    if (errors[name as keyof FormErrors]) {
      setErrors((prev) => ({ ...prev, [name]: undefined }));
    }
    if (submitError) {
      setSubmitError(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validate()) {
      return;
    }

    if (formData.website) {
      setIsSuccessOpen(true);
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    setCardError(null);

    try {
      let paymentMethodId: string | undefined;

      if (requiresCardPayment) {
        if (!stripeInstance || !cardElementRef.current) {
          throw new Error(
            "Il modulo di pagamento con carta si sta ancora caricando. Attendi un istante e riprova."
          );
        }

        const { paymentMethod, error: pmError } = await stripeInstance.createPaymentMethod({
          type: "card",
          card: cardElementRef.current,
          billing_details: {
            name: formData.name.trim(),
            email: formData.email.trim(),
            phone: formData.phone.trim() || undefined,
          },
        });

        if (pmError) {
          setCardError(pmError.message || "Controlla i dati della carta.");
          throw new Error(pmError.message || "Errore nei dati della carta di credito.");
        }

        paymentMethodId = paymentMethod?.id;
      }

      const tourTitle = selectedTour?.title.rendered
        ? selectedTour.title.rendered.replace(/<[^>]*>?/gm, "").trim()
        : `Tour #${formData.tourId}`;

      const payload = {
        name: formData.name.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        tour: tourTitle,
        tour_id: Number(formData.tourId) || formData.tourId,
        date: formData.date,
        quantity: effectiveQuantity,
        language: effectiveLanguage || undefined,
        extra_service_ids: selectedExtraIds,
        coupon_code: discountPercent > 0 ? couponCode.trim().toUpperCase() : undefined,
        total: finalTotal.toFixed(2),
        discount: discountPercent > 0 ? `${discountPercent}%` : undefined,
        message: formData.message.trim(),
        payment_method_id: paymentMethodId,
      };

      const response = await submitForm("booking", payload);
      const result = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 400 && result?.errors) {
          setErrors(result.errors);
        }
        throw new Error(
          result?.message ||
            "Impossibile completare la prenotazione in questo momento. Riprova tra poco."
        );
      }

      let finalPaymentStatus =
        result?.payment_status || (requiresCardPayment ? "paid" : "on_request");
      const bookingRef = result?.booking_ref;

      if (result?.requires_action && result?.payment_intent_client_secret && stripeInstance) {
        const { paymentIntent, error: confirmError } = await stripeInstance.confirmCardPayment(
          result.payment_intent_client_secret
        );

        if (confirmError) {
          throw new Error(confirmError.message || "Autenticazione 3D Secure non riuscita.");
        }

        if (paymentIntent?.status === "succeeded") {
          const confirmRes = await submitForm("booking-confirm", {
            booking_id: result.booking_id,
            payment_intent_id: paymentIntent.id,
          });
          const confirmData = await confirmRes.json().catch(() => null);
          if (!confirmRes.ok) {
            throw new Error(
              confirmData?.message || "Pagamento completato, ma errore nella conferma finale."
            );
          }
          finalPaymentStatus = "paid";
        } else {
          throw new Error("Il pagamento con carta non è stato completato.");
        }
      }

      setSubmittedData({
        name: formData.name.trim(),
        tourTitle,
        bookingRef,
        paymentStatus: finalPaymentStatus,
        total: finalTotal,
      });
      setIsSuccessOpen(true);

      cardElementRef.current?.clear();
      setFormData({
        name: "",
        email: "",
        phone: "",
        tourId: "",
        date: "",
        quantity: 1,
        language: "",
        message: "",
        website: "",
      });
      setSelectedExtraIds([]);
      setCouponCode("");
      setDiscountPercent(0);
      setCouponMessage(null);
      setErrors({});
      setCardError(null);

      setTimeout(() => {
        successModalCloseRef.current?.focus();
      }, 100);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Si è verificato un errore durante la prenotazione.";
      setSubmitError(msg);
      errorSummaryRef.current?.focus();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 -mt-16 md:-mt-24 relative z-20">
      <div className="bg-white rounded-3xl shadow-2xl border border-gray-100 p-6 sm:p-10 md:p-12">
        <div className="text-center mb-10 pb-6 border-b border-gray-100">
          <span className="inline-block text-xs font-bold uppercase tracking-widest text-amber-600 bg-amber-50 px-4 py-1.5 rounded-full mb-3 border border-amber-200">
            Modulo di Prenotazione &amp; Pagamento Sicuro
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-teal-950 tracking-tight">
            Completa la Tua Prenotazione
          </h2>
          <p className="text-sm sm:text-base text-gray-500 mt-2 max-w-xl mx-auto">
            Seleziona il pacchetto, verifica la disponibilità e conferma immediatamente la tua esperienza.
          </p>
        </div>

        {submitError && (
          <div
            ref={errorSummaryRef}
            tabIndex={-1}
            role="alert"
            aria-live="polite"
            className="mb-8 p-5 rounded-2xl bg-red-50 border border-red-200 text-red-900 focus:outline-none focus:ring-2 focus:ring-red-400"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-sm sm:text-base">Si è verificato un problema</h3>
                <p className="text-xs sm:text-sm mt-1">{submitError}</p>
              </div>
              <button
                type="button"
                onClick={() => setSubmitError(null)}
                className="text-xs font-bold text-red-700 hover:text-red-900 underline shrink-0 cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          </div>
        )}

        {selectedTour && !availability.isOpen && (
          <div className="mb-8 p-5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-3">
            <TicketOffIcon className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-sm sm:text-base">
                Offerta non attualmente disponibile ({availability.statusLabel})
              </h3>
              <p className="text-xs sm:text-sm mt-1">
                Il periodo di validità di questo pacchetto non è attivo oppure l&apos;offerta è stata chiusa. Puoi selezionare un altro itinerario o contattarci su WhatsApp.
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          <div className="hidden" aria-hidden="true">
            <label htmlFor={`${formId}-website`}>Website</label>
            <input
              type="text"
              name="website"
              id={`${formId}-website`}
              value={formData.website}
              onChange={handleChange}
              tabIndex={-1}
              autoComplete="off"
            />
          </div>

          {/* Section 1: Informazioni Personali */}
          <div className="rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
            <button
              type="button"
              onClick={() => toggleSection("personal")}
              aria-expanded={openSections.personal}
              className="w-full bg-gray-50 hover:bg-gray-100/80 p-5 flex items-center justify-between text-left transition cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <UsersIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900">1. Informazioni di Contatto</h3>
                  <p className="text-xs text-gray-500">I tuoi dati per la ricevuta e conferma</p>
                </div>
              </div>
              {openSections.personal ? (
                <ChevronUpIcon className="w-5 h-5 text-gray-400" />
              ) : (
                <ChevronDownIcon className="w-5 h-5 text-gray-400" />
              )}
            </button>

            <div className={`p-6 bg-white space-y-5 border-t border-gray-100 ${openSections.personal ? "" : "hidden"}`}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor={`${formId}-name`}
                    className="block text-xs font-bold text-gray-700 uppercase mb-1"
                  >
                    Nome e Cognome <span className="text-red-500" aria-hidden="true">*</span>
                  </label>
                  <input
                    type="text"
                    name="name"
                    id={`${formId}-name`}
                    value={formData.name}
                    onChange={handleChange}
                    required
                    aria-required="true"
                    aria-invalid={!!errors.name}
                    aria-describedby={errors.name ? `${formId}-name-error` : undefined}
                    placeholder="Mario Rossi"
                    className={`w-full px-4 py-3 rounded-xl border text-sm transition focus:outline-none focus:ring-2 ${
                      errors.name
                        ? "border-red-400 focus:ring-red-300 bg-red-50/30"
                        : "border-gray-200 focus:border-amber-400 focus:ring-amber-300/40"
                    }`}
                  />
                  {errors.name && (
                    <p id={`${formId}-name-error`} role="alert" className="mt-1 text-xs text-red-600 font-medium">
                      {errors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor={`${formId}-email`}
                    className="block text-xs font-bold text-gray-700 uppercase mb-1"
                  >
                    Indirizzo Email <span className="text-red-500" aria-hidden="true">*</span>
                  </label>
                  <input
                    type="email"
                    name="email"
                    id={`${formId}-email`}
                    value={formData.email}
                    onChange={handleChange}
                    required
                    aria-required="true"
                    aria-invalid={!!errors.email}
                    aria-describedby={errors.email ? `${formId}-email-error` : undefined}
                    placeholder="mario.rossi@example.com"
                    className={`w-full px-4 py-3 rounded-xl border text-sm transition focus:outline-none focus:ring-2 ${
                      errors.email
                        ? "border-red-400 focus:ring-red-300 bg-red-50/30"
                        : "border-gray-200 focus:border-amber-400 focus:ring-amber-300/40"
                    }`}
                  />
                  {errors.email && (
                    <p id={`${formId}-email-error`} role="alert" className="mt-1 text-xs text-red-600 font-medium">
                      {errors.email}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor={`${formId}-phone`}
                  className="block text-xs font-bold text-gray-700 uppercase mb-1"
                >
                  Recapito Telefonico / WhatsApp
                </label>
                <input
                  type="tel"
                  name="phone"
                  id={`${formId}-phone`}
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder="+39 333 1234567"
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 text-sm transition focus:border-amber-400 focus:ring-2 focus:ring-amber-300/40 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Dettagli del Tour */}
          <div className="rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
            <button
              type="button"
              onClick={() => toggleSection("tour")}
              aria-expanded={openSections.tour}
              className="w-full bg-gray-50 hover:bg-gray-100/80 p-5 flex items-center justify-between text-left transition cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-teal-100 text-[#1B5E5F] flex items-center justify-center shrink-0">
                  <MapPinIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900">
                    2. Dettagli del Tour, Partecipanti &amp; Opzioni
                  </h3>
                  <p className="text-xs text-gray-500">Seleziona itinerario, numero ospiti, data e servizi extra</p>
                </div>
              </div>
              {openSections.tour ? (
                <ChevronUpIcon className="w-5 h-5 text-gray-400" />
              ) : (
                <ChevronDownIcon className="w-5 h-5 text-gray-400" />
              )}
            </button>

            <div className={`p-6 bg-white space-y-5 border-t border-gray-100 ${openSections.tour ? "" : "hidden"}`}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor={`${formId}-tour`}
                    className="block text-xs font-bold text-gray-700 uppercase mb-1"
                  >
                    Pacchetto Tour <span className="text-red-500" aria-hidden="true">*</span>
                  </label>
                  <select
                    name="tourId"
                    id={`${formId}-tour`}
                    value={formData.tourId}
                    onChange={handleChange}
                    required
                    aria-required="true"
                    aria-invalid={!!errors.tour}
                    aria-describedby={errors.tour ? `${formId}-tour-error` : undefined}
                    className={`w-full px-4 py-3 rounded-xl border text-sm transition focus:outline-none focus:ring-2 ${
                      errors.tour
                        ? "border-red-400 focus:ring-red-300 bg-red-50/30"
                        : "border-gray-200 focus:border-amber-400 focus:ring-amber-300/40"
                    }`}
                  >
                    <option value="">-- Seleziona un tour package --</option>
                    {initialTours.map((t) => {
                      const price = t.acf?.Price
                        ? parseFloat(String(t.acf.Price).replace(",", "."))
                        : null;
                      const priceLabel = price && !isNaN(price) ? `(€ ${price.toFixed(2)})` : "";
                      const cleanTitle = t.title.rendered.replace(/<[^>]*>?/gm, "").trim();
                      return (
                        <option key={t.id} value={t.id}>
                          {cleanTitle} {priceLabel}
                        </option>
                      );
                    })}
                  </select>
                  {errors.tour && (
                    <p id={`${formId}-tour-error`} role="alert" className="mt-1 text-xs text-red-600 font-medium">
                      {errors.tour}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor={`${formId}-quantity`}
                    className="block text-xs font-bold text-gray-700 uppercase mb-1"
                  >
                    Numero di Partecipanti{" "}
                    <span className="text-[11px] font-normal text-gray-500">
                      (Min {participantBounds.min} – Max {participantBounds.max})
                    </span>{" "}
                    <span className="text-red-500" aria-hidden="true">*</span>
                  </label>
                  <input
                    type="number"
                    name="quantity"
                    id={`${formId}-quantity`}
                    min={participantBounds.min}
                    max={participantBounds.max}
                    value={effectiveQuantity}
                    onChange={handleChange}
                    required
                    aria-required="true"
                    aria-invalid={!!errors.quantity}
                    aria-describedby={errors.quantity ? `${formId}-quantity-error` : undefined}
                    className={`w-full px-4 py-3 rounded-xl border text-sm transition focus:outline-none focus:ring-2 ${
                      errors.quantity
                        ? "border-red-400 focus:ring-red-300 bg-red-50/30"
                        : "border-gray-200 focus:border-amber-400 focus:ring-amber-300/40"
                    }`}
                  />
                  {errors.quantity && (
                    <p id={`${formId}-quantity-error`} role="alert" className="mt-1 text-xs text-red-600 font-medium">
                      {errors.quantity}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor={`${formId}-date`}
                    className="block text-xs font-bold text-gray-700 uppercase mb-1"
                  >
                    Data Desiderata <span className="text-red-500" aria-hidden="true">*</span>
                  </label>
                  <input
                    type="date"
                    name="date"
                    id={`${formId}-date`}
                    min={isHydrated ? dateBounds.minDate : undefined}
                    max={dateBounds.maxDate}
                    value={formData.date}
                    onChange={handleChange}
                    required
                    aria-required="true"
                    aria-invalid={!!errors.date}
                    aria-describedby={errors.date ? `${formId}-date-error` : undefined}
                    className={`w-full px-4 py-3 rounded-xl border text-sm transition focus:outline-none focus:ring-2 ${
                      errors.date
                        ? "border-red-400 focus:ring-red-300 bg-red-50/30"
                        : "border-gray-200 focus:border-amber-400 focus:ring-amber-300/40"
                    }`}
                  />
                  {(effectiveConfig?.valid_from || effectiveConfig?.valid_to) && (
                    <p className="text-[11px] text-gray-500 mt-1">
                      Validità pacchetto:{" "}
                      {effectiveConfig.valid_from
                        ? `dal ${formatItalianDate(effectiveConfig.valid_from)} `
                        : ""}
                      {effectiveConfig.valid_to ? `al ${formatItalianDate(effectiveConfig.valid_to)}` : ""}
                    </p>
                  )}
                  {errors.date && (
                    <p id={`${formId}-date-error`} role="alert" className="mt-1 text-xs text-red-600 font-medium">
                      {errors.date}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor={`${formId}-total`}
                    className="block text-xs font-bold text-gray-700 uppercase mb-1"
                  >
                    Totale da Pagare
                  </label>
                  <input
                    type="text"
                    id={`${formId}-total`}
                    readOnly
                    value={
                      finalTotal > 0
                        ? `€ ${finalTotal.toFixed(2)}${discountPercent > 0 ? ` (-${discountPercent}%)` : ""}`
                        : "Su richiesta"
                    }
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-amber-50/60 font-bold text-amber-900 text-sm focus:outline-none cursor-default"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    {unitPrice > 0
                      ? `Base: € ${unitPrice.toFixed(2)} × ${effectiveQuantity}${extrasTotal > 0 ? ` + € ${extrasTotal.toFixed(2)} extra` : ""}`
                      : "Nessun addebito anticipato per quotazioni su richiesta."}
                  </p>
                </div>
              </div>

              {effectiveLanguages.length > 0 && (
                <div>
                  <label
                    htmlFor={`${formId}-language`}
                    className="flex items-center gap-1.5 text-xs font-bold text-gray-700 uppercase mb-1"
                  >
                    <LanguagesIcon className="w-4 h-4 text-[#1B5E5F]" />
                    <span>Lingua Preferita</span>
                  </label>
                  <select
                    name="language"
                    id={`${formId}-language`}
                    value={effectiveLanguage}
                    onChange={handleChange}
                    className="w-full md:w-1/2 px-4 py-3 rounded-xl border border-gray-200 text-sm focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-300/40"
                  >
                    {effectiveLanguages.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {extraServices.length > 0 && (
                <div className="pt-3 border-t border-gray-100 space-y-2.5">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-gray-700 uppercase">
                    <SparklesIcon className="w-4 h-4 text-[#E6A532]" />
                    <span>Servizi Aggiuntivi Su Richiesta</span>
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {extraServices.map((srv) => {
                      const checked = selectedExtraIds.includes(srv.id);
                      return (
                        <label
                          key={srv.id}
                          className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-xs cursor-pointer transition ${
                            checked
                              ? "border-amber-400 bg-amber-50/70"
                              : "border-gray-200 bg-gray-50/60 hover:bg-gray-50"
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleExtra(srv.id)}
                              className="mt-0.5 rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                            />
                            <div>
                              <span className="font-bold text-gray-900 block">{srv.title}</span>
                              {srv.description && (
                                <span className="text-[11px] text-gray-500">{srv.description}</span>
                              )}
                            </div>
                          </div>
                          <span className="font-bold text-[#1B5E5F] shrink-0">
                            {srv.price > 0 ? `+€${srv.price.toFixed(2)}` : "Su richiesta"}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-gray-100">
                <label
                  htmlFor={`${formId}-coupon`}
                  className="block text-xs font-bold text-gray-700 uppercase mb-1"
                >
                  Hai un codice coupon promozionale?
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    id={`${formId}-coupon`}
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder="Es. SAVE20"
                    disabled={discountPercent > 0}
                    className="flex-1 px-4 py-2.5 rounded-xl border border-gray-200 text-sm uppercase font-mono tracking-wider focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-300/40 disabled:bg-gray-100"
                  />
                  <button
                    type="button"
                    onClick={handleCouponApply}
                    disabled={discountPercent > 0 || !couponCode.trim()}
                    className="bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition cursor-pointer"
                  >
                    Applica
                  </button>
                </div>
                {couponMessage && (
                  <p
                    role="alert"
                    className={`text-xs mt-1.5 font-medium ${
                      couponMessage.isError ? "text-red-600" : "text-emerald-700"
                    }`}
                  >
                    {couponMessage.text}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Section 3: Richieste Aggiuntive */}
          <div className="rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
            <button
              type="button"
              onClick={() => toggleSection("requirements")}
              aria-expanded={openSections.requirements}
              className="w-full bg-gray-50 hover:bg-gray-100/80 p-5 flex items-center justify-between text-left transition cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                  <TagIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900">
                    3. Richieste Aggiuntive o Note
                  </h3>
                  <p className="text-xs text-gray-500">Allergie, esigenze alimentari o note speciali</p>
                </div>
              </div>
              {openSections.requirements ? (
                <ChevronUpIcon className="w-5 h-5 text-gray-400" />
              ) : (
                <ChevronDownIcon className="w-5 h-5 text-gray-400" />
              )}
            </button>

            <div className={`p-6 bg-white border-t border-gray-100 ${openSections.requirements ? "" : "hidden"}`}>
              <label
                htmlFor={`${formId}-message`}
                className="block text-xs font-bold text-gray-700 uppercase mb-1"
              >
                Messaggio / Note Speciali
              </label>
              <textarea
                name="message"
                id={`${formId}-message`}
                rows={4}
                value={formData.message}
                onChange={handleChange}
                placeholder="Segnalaci eventuali esigenze di accessibilità, allergie o richieste personalizzate per il tuo gruppo..."
                className="w-full px-4 py-3 rounded-xl border border-gray-200 text-sm focus:border-amber-400 focus:ring-2 focus:ring-amber-300/40 focus:outline-none"
              />
            </div>
          </div>

          {/* Section 4: Pagamento Diretto con Carta (Stripe Elements) */}
          <div className="rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
            <button
              type="button"
              onClick={() => toggleSection("payment")}
              aria-expanded={openSections.payment}
              className="w-full bg-gray-50 hover:bg-gray-100/80 p-5 flex items-center justify-between text-left transition cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <CreditCardIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900">
                    4. Dati di Pagamento (Carta di Credito / Debito)
                  </h3>
                  <p className="text-xs text-gray-500">Transazione crittografata gestita direttamente tramite Stripe</p>
                </div>
              </div>
              {openSections.payment ? (
                <ChevronUpIcon className="w-5 h-5 text-gray-400" />
              ) : (
                <ChevronDownIcon className="w-5 h-5 text-gray-400" />
              )}
            </button>

            <div className={`p-6 bg-white space-y-4 border-t border-gray-100 ${openSections.payment ? "" : "hidden"}`}>
              {requiresCardPayment ? (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-xs font-bold text-gray-700 uppercase">
                      Dettagli Carta (Visa, Mastercard, American Express) <span className="text-red-500">*</span>
                    </label>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                      <LockIcon className="w-3 h-3" />
                      <span>SSL Sicuro</span>
                    </span>
                  </div>

                  <div
                    id="card-element"
                    ref={cardMountRef}
                    className={`w-full rounded-xl border bg-slate-50 px-4 py-3.5 transition ${
                      cardError ? "border-red-400 bg-red-50/30" : "border-gray-200 focus-within:border-amber-400"
                    }`}
                  />

                  {!stripeCardReady && (
                    <p className="mt-2 text-xs text-slate-400">
                      Inizializzazione modulo sicuro Stripe in corso...
                    </p>
                  )}

                  {cardError && (
                    <p role="alert" className="mt-2 text-xs text-red-600 font-medium">
                      {cardError}
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200/80 text-xs text-teal-900">
                  Questo itinerario è disponibile con quotazione su misura: inviando il modulo registreremo la tua richiesta su WordPress senza alcun addebito immediato.
                </div>
              )}
            </div>
          </div>

          <div className="pt-4">
            <button
              type="submit"
              disabled={isSubmitting || (Boolean(selectedTour) && !availability.isOpen)}
              className="w-full bg-gradient-to-r from-amber-500 to-amber-600 hover:opacity-95 text-white font-extrabold py-4 px-8 rounded-2xl shadow-lg hover:shadow-xl transform hover:scale-[1.01] active:scale-[0.99] transition duration-200 flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2Icon className="w-5 h-5 animate-spin" />
                  <span>
                    {requiresCardPayment
                      ? "Elaborazione pagamento e conferma..."
                      : "Invio prenotazione in corso..."}
                  </span>
                </>
              ) : (
                <>
                  <PaperPlaneIcon className="w-5 h-5" />
                  <span>
                    {requiresCardPayment
                      ? `PAGA € ${finalTotal.toFixed(2)} E CONFERMA PRENOTAZIONE`
                      : "INVIA RICHIESTA DI PRENOTAZIONE"}
                  </span>
                </>
              )}
            </button>
            <p className="text-center text-xs text-gray-500 mt-3">
              Riceverai immediatamente un riepilogo via email con il codice di riferimento della tua prenotazione.
            </p>
          </div>
        </form>
      </div>

      {isSuccessOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${formId}-success-title`}
          className="fixed inset-0 bg-black/60 backdrop-blur-md z-[3000] flex items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <div className="bg-white rounded-3xl max-w-lg w-full p-8 sm:p-10 shadow-2xl text-center relative border border-amber-100">
            <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6 shadow-inner">
              <CheckCircleIcon className="w-10 h-10" />
            </div>
            <h3
              id={`${formId}-success-title`}
              className="text-2xl font-extrabold text-gray-900 mb-3"
            >
              {submittedData?.paymentStatus === "paid"
                ? "Pagamento Riuscito & Prenotazione Confermata!"
                : "Richiesta di Prenotazione Ricevuta!"}
            </h3>
            <p className="text-gray-600 text-sm sm:text-base leading-relaxed mb-4">
              {submittedData?.name ? (
                <>
                  Grazie <strong>{submittedData.name}</strong>! Abbiamo confermato la tua prenotazione per{" "}
                  <strong>{submittedData.tourTitle}</strong>.
                </>
              ) : (
                "Grazie! Abbiamo registrato la tua prenotazione."
              )}
            </p>
            {submittedData?.bookingRef && (
              <div className="mb-6 inline-block rounded-full bg-teal-50 border border-teal-200 px-4 py-1.5 text-xs font-bold text-[#1B5E5F]">
                Codice Riferimento: {submittedData.bookingRef}
              </div>
            )}
            <div className="p-4 rounded-2xl bg-amber-50 text-amber-900 text-xs text-left mb-8 border border-amber-200 space-y-1">
              <p className="font-bold">Cosa succede adesso?</p>
              <p>1. I tuoi dati sono stati registrati nel sistema prenotazioni IncanTour.</p>
              <p>2. Riceverai a breve la conferma dettagliata all&apos;indirizzo email indicato.</p>
              <p>3. Per urgenze puoi scriverci su WhatsApp al +39 338 435 7143.</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <Link
                href="/tours"
                className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-800 text-sm font-bold py-3.5 px-6 rounded-xl transition text-center"
              >
                Esplora altri tour
              </Link>
              <button
                ref={successModalCloseRef}
                type="button"
                onClick={() => setIsSuccessOpen(false)}
                className="flex-1 bg-gradient-to-r from-amber-500 to-amber-600 text-white text-sm font-bold py-3.5 px-6 rounded-xl shadow hover:opacity-95 transition cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
