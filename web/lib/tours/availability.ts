import type { Tour, TourOfferConfig } from "@/lib/wordpress/types";

export type AvailabilityReason =
  | "open"
  | "closed"
  | "in_period"
  | "not_yet_started"
  | "expired";

export type TourAvailability = {
  isOpen: boolean;
  reason: AvailabilityReason;
  statusLabel: string;
};

/** Local YYYY-MM-DD date string without UTC off-by-one shifts. */
export function getLocalIsoDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatItalianDate(isoDate?: string): string {
  if (!isoDate) return "";
  const match = String(isoDate).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return isoDate;
}

export function formatDurationHours(
  durationHours?: number | null,
  legacyDuration?: string
): string | null {
  if (typeof durationHours === "number" && !Number.isNaN(durationHours) && durationHours > 0) {
    if (durationHours === 0.5) return "30 Minuti";
    if (durationHours === 1) return "1 Ora";
    if (durationHours === 1.5) return "1 Ora e mezza";
    if (Number.isInteger(durationHours)) return `${durationHours} Ore`;
    if (durationHours % 1 === 0.5) return `${Math.floor(durationHours)} Ore e mezza`;
    return `${String(durationHours).replace(".", ",")} Ore`;
  }

  const trimmed = legacyDuration ? String(legacyDuration).trim() : "";
  return trimmed || null;
}

export function evaluateTourAvailability(
  config?: Partial<TourOfferConfig> | null,
  todayIso = getLocalIsoDate()
): TourAvailability {
  const status = config?.offer_status ?? "auto";
  const validFrom = config?.valid_from?.trim() || "";
  const validTo = config?.valid_to?.trim() || "";

  if (status === "closed") {
    return {
      isOpen: false,
      reason: "closed",
      statusLabel: "Offerta momentaneamente sospesa",
    };
  }

  if (status === "open") {
    return {
      isOpen: true,
      reason: "open",
      statusLabel: "Disponibile",
    };
  }

  if (validFrom && todayIso < validFrom) {
    return {
      isOpen: false,
      reason: "not_yet_started",
      statusLabel: `Attiva dal ${formatItalianDate(validFrom)}`,
    };
  }

  if (validTo && todayIso > validTo) {
    return {
      isOpen: false,
      reason: "expired",
      statusLabel: "Offerta scaduta",
    };
  }

  return {
    isOpen: true,
    reason: validFrom || validTo ? "in_period" : "open",
    statusLabel: "Disponibile",
  };
}

export function getParticipantBounds(config?: Partial<TourOfferConfig> | null): {
  enabled: boolean;
  min: number;
  max: number;
} {
  if (config?.enable_participants) {
    const min = Math.max(1, Number(config.min_participants) || 1);
    const max = Math.max(min, Number(config.max_participants) || 10);
    return { enabled: true, min, max };
  }
  return { enabled: false, min: 1, max: 20 };
}

export function getBookingDateBounds(
  config?: Partial<TourOfferConfig> | null,
  todayIso = getLocalIsoDate()
): { minDate: string; maxDate?: string } {
  const validFrom = config?.valid_from?.trim() || "";
  const validTo = config?.valid_to?.trim() || "";
  const minDate = validFrom && validFrom > todayIso ? validFrom : todayIso;
  return {
    minDate,
    maxDate: validTo || undefined,
  };
}

export function getTourLocationsList(tour: Pick<Tour, "acf" | "offerConfig">): string[] {
  const seen = new Set<string>();
  const add = (val?: string) => {
    const clean = (val || "").trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
    }
  };

  if (Array.isArray(tour.offerConfig?.locations)) {
    for (const loc of tour.offerConfig.locations) {
      add(loc);
    }
  }

  if (seen.size === 0 && tour.acf?.Location) {
    for (const part of String(tour.acf.Location).split(",")) {
      add(part);
    }
  }

  return Array.from(seen);
}

export function getTourShortDescription(tour: Pick<Tour, "acf" | "offerConfig" | "content">): string {
  const fromConfig = tour.offerConfig?.short_description?.trim();
  if (fromConfig) return fromConfig;

  const fromAcf = tour.acf?.description ? String(tour.acf.description).trim() : "";
  if (fromAcf) return fromAcf;

  return "";
}
