import type {
  ExtraServiceItem,
  GalleryImageItem,
  GuidelineItem,
  Tour,
  TourAcf,
  TourOfferConfig,
  WordPressEntity,
  WordPressTerm,
} from "@/lib/wordpress/types";

export function featuredImage(entity: WordPressEntity): string | undefined {
  return entity._embedded?.["wp:featuredmedia"]?.[0]?.source_url;
}

export function extractTerms(entity: WordPressEntity): WordPressTerm[] {
  if (!entity._embedded?.["wp:term"]) return [];
  return entity._embedded["wp:term"].flat();
}

export function parseStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((v) => (typeof v === "string" ? v.trim() : ""))
      .filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split(/\r\n|\r|\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function stripTagsPlain(html: string): string {
  return html.replace(/<[^>]*>?/gm, "").trim();
}

function normalizeGallery(
  rawGallery: unknown,
  fallbackTitle: string
): GalleryImageItem[] {
  if (!Array.isArray(rawGallery)) return [];
  return rawGallery
    .map((item, idx): GalleryImageItem | null => {
      if (typeof item === "string" && item.trim()) {
        return { url: item.trim(), alt: `${fallbackTitle} - foto ${idx + 1}` };
      }
      if (item && typeof item === "object" && "url" in item) {
        const obj = item as { id?: number; url?: string; alt?: string };
        if (obj.url && typeof obj.url === "string") {
          return {
            id: typeof obj.id === "number" ? obj.id : undefined,
            url: obj.url,
            alt: obj.alt || `${fallbackTitle} - foto ${idx + 1}`,
          };
        }
      }
      return null;
    })
    .filter((img): img is GalleryImageItem => img !== null);
}

export function normalizeOfferConfig(
  entity: WordPressEntity<TourAcf>,
  terms: WordPressTerm[],
  sanitizeHtmlFn?: (html: string) => string
): TourOfferConfig {
  const raw = entity.offer_config ?? {};
  const acf = entity.acf ?? {};
  const fallbackTitle = entity.title?.rendered
    ? stripTagsPlain(entity.title.rendered)
    : "Tour IncanTour";

  // Locations: prefer REST offer_config.locations, else tour_location terms, else acf.Location
  const locSet = new Set<string>();
  if (Array.isArray(raw.locations)) {
    for (const l of raw.locations) {
      if (typeof l === "string" && l.trim()) locSet.add(l.trim());
    }
  }
  if (locSet.size === 0) {
    for (const term of terms) {
      if (term.taxonomy === "tour_location" && term.name?.trim()) {
        locSet.add(term.name.trim());
      }
    }
  }
  if (locSet.size === 0 && acf.Location) {
    for (const part of String(acf.Location).split(",")) {
      if (part.trim()) locSet.add(part.trim());
    }
  }

  // Gallery: respect explicit enable_gallery flag when present; otherwise fallback to legacy acf.gallery
  const rawGal = raw.gallery && raw.gallery.length > 0 ? raw.gallery : acf.gallery;
  const normalizedGallery = normalizeGallery(rawGal, fallbackTitle);
  const enableGallery =
    typeof raw.enable_gallery === "boolean"
      ? raw.enable_gallery && normalizedGallery.length > 0
      : normalizedGallery.length > 0;

  // Included / Not Included: respect flag when offer_config exists, else fallback to legacy acf fields
  const rawIncluded = parseStringList(
    raw.enable_included !== undefined ? raw.included : acf.included
  );
  const enableIncluded =
    typeof raw.enable_included === "boolean"
      ? raw.enable_included && rawIncluded.length > 0
      : rawIncluded.length > 0;

  const rawNotIncluded = parseStringList(
    raw.enable_not_included !== undefined ? raw.not_included : acf.not_included
  );
  const enableNotIncluded =
    typeof raw.enable_not_included === "boolean"
      ? raw.enable_not_included && rawNotIncluded.length > 0
      : rawNotIncluded.length > 0;

  const guidelines: GuidelineItem[] = Array.isArray(raw.guidelines)
    ? (raw.guidelines as unknown[])
        .map((g): GuidelineItem | null => {
          if (typeof g === "string" && g.trim()) return { title: "", text: g.trim() };
          if (g && typeof g === "object") {
            const obj = g as { title?: unknown; text?: unknown };
            if (obj.text || obj.title) {
              return {
                title: obj.title ? String(obj.title).trim() : "",
                text: String(obj.text || "").trim(),
              };
            }
          }
          return null;
        })
        .filter((g): g is GuidelineItem => g !== null)
    : [];
  const enableGuidelines = Boolean(raw.enable_guidelines) && guidelines.length > 0;

  const extraServices: ExtraServiceItem[] = Array.isArray(raw.extra_services)
    ? raw.extra_services
        .map((srv, idx): ExtraServiceItem | null => {
          if (!srv || !srv.title) return null;
          return {
            id: String(srv.id || `extra_${entity.id}_${idx}`),
            title: String(srv.title).trim(),
            description: srv.description ? String(srv.description).trim() : "",
            price:
              typeof srv.price === "number" && !Number.isNaN(srv.price)
                ? Math.max(0, srv.price)
                : Number(srv.price) || 0,
          };
        })
        .filter((s): s is ExtraServiceItem => s !== null)
    : [];

  const relatedIds = Array.isArray(raw.related_tour_ids)
    ? raw.related_tour_ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
    : [];

  const enableExtras =
    Boolean(raw.enable_extras) && (extraServices.length > 0 || relatedIds.length > 0);

  const minP = Math.max(1, Number(raw.min_participants) || 1);
  const maxP = Math.max(minP, Number(raw.max_participants) || 10);

  const durationNum =
    typeof raw.duration_hours === "number" && !Number.isNaN(raw.duration_hours)
      ? raw.duration_hours
      : raw.duration_hours !== undefined &&
          raw.duration_hours !== null &&
          !Number.isNaN(Number(raw.duration_hours))
        ? Number(raw.duration_hours)
        : null;

  const cleanProgram =
    typeof raw.program === "string" && raw.program.trim()
      ? sanitizeHtmlFn
        ? sanitizeHtmlFn(raw.program)
        : ""
      : "";

  return {
    subtitle: typeof raw.subtitle === "string" ? raw.subtitle.trim() : undefined,
    locations: Array.from(locSet),
    enable_participants: Boolean(raw.enable_participants),
    min_participants: minP,
    max_participants: maxP,
    enable_difficulty: Boolean(raw.enable_difficulty),
    difficulty: Math.min(5, Math.max(1, Number(raw.difficulty) || 3)),
    duration_hours: durationNum && durationNum > 0 ? durationNum : null,
    offer_status:
      raw.offer_status === "open" || raw.offer_status === "closed" || raw.offer_status === "auto"
        ? raw.offer_status
        : "auto",
    valid_from: typeof raw.valid_from === "string" ? raw.valid_from.trim() : "",
    valid_to: typeof raw.valid_to === "string" ? raw.valid_to.trim() : "",
    schedule_label: typeof raw.schedule_label === "string" ? raw.schedule_label.trim() : "",
    languages: parseStringList(raw.languages),
    short_description:
      typeof raw.short_description === "string" && raw.short_description.trim()
        ? raw.short_description.trim()
        : typeof acf.description === "string"
          ? acf.description.trim()
          : "",
    enable_gallery: enableGallery,
    gallery: enableGallery ? normalizedGallery : [],
    program: cleanProgram,
    enable_map:
      Boolean(raw.enable_map) &&
      Boolean(raw.map_address || (raw.map_lat != null && raw.map_lng != null)),
    map_address: typeof raw.map_address === "string" ? raw.map_address.trim() : "",
    map_lat: typeof raw.map_lat === "number" ? raw.map_lat : null,
    map_lng: typeof raw.map_lng === "number" ? raw.map_lng : null,
    enable_included: enableIncluded,
    included: enableIncluded ? rawIncluded : [],
    enable_not_included: enableNotIncluded,
    not_included: enableNotIncluded ? rawNotIncluded : [],
    enable_guidelines: enableGuidelines,
    guidelines: enableGuidelines ? guidelines : [],
    enable_extras: enableExtras,
    extra_services: enableExtras ? extraServices : [],
    related_tour_ids: enableExtras ? relatedIds : [],
    is_currently_open: raw.is_currently_open,
    availability_reason: raw.availability_reason,
  };
}

export function normalizeTour(
  entity: WordPressEntity<TourAcf>,
  sanitizeHtmlFn?: (html: string) => string
): Tour {
  const terms = extractTerms(entity);
  return {
    ...entity,
    featuredImageUrl: featuredImage(entity),
    sanitizedContent: sanitizeHtmlFn ? sanitizeHtmlFn(entity.content?.rendered ?? "") : "",
    terms,
    offerConfig: normalizeOfferConfig(entity, terms, sanitizeHtmlFn),
  };
}
