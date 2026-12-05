import "server-only";

import sanitizeHtml from "sanitize-html";
import type { Metadata } from "next";

import type {
  BookingFormData,
  ContactFormData,
  ExtraServiceItem,
  FAQItem,
  GalleryImageItem,
  GiftVoucherFormData,
  GroupFormData,
  GuidelineItem,
  Post,
  RootsFormData,
  Tour,
  TourAcf,
  TourOfferConfig,
  WeddingFormData,
  WordPressEntity,
  WordPressTerm,
} from "@/lib/wordpress/types";

const allowedTags = [
  "a", "b", "blockquote", "br", "code", "details", "div", "em", "figcaption", "figure",
  "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "li", "ol", "p", "pre",
  "small", "span", "strong", "sub", "summary", "sup", "table", "tbody", "td",
  "th", "thead", "tr", "ul",
];

/** Sanitize untrusted CMS HTML before passing it to a rich-text renderer. */
export function sanitizeWordPressHtml(html: string) {
  if (!html) return "";

  // Replace horizontal separator lines (<hr>) with an empty line break as requested
  let prepared = html.replace(/<hr[^>]*\/?>/gi, '<p class="empty-line-break">&nbsp;</p>');

  // Preserve empty WordPress paragraphs as empty line skips
  prepared = prepared.replace(/<p([^>]*)>\s*<\/p>/gi, '<p$1 class="empty-line-break">&nbsp;</p>');

  return sanitizeHtml(prepared, {
    allowedTags,
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      img: ["src", "alt", "width", "height", "loading", "srcset", "sizes"],
      details: ["open"],
      "*": ["class", "id"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer" }, true),
    },
  });
}

export function getWordPressUrl(): string {
  return (process.env.WORDPRESS_URL || "https://staging.incantour.it/wordpress").replace(/\/$/, "");
}

export function getWordPressRestBase(): string {
  return (process.env.WORDPRESS_REST_BASE || `${getWordPressUrl()}/wp-json/wp/v2`).replace(/\/$/, "");
}

export function getCustomApiBase(): string {
  return (process.env.WORDPRESS_CUSTOM_API_BASE || `${getWordPressUrl()}/wp-json/tourism/v1`).replace(/\/$/, "");
}

export function getIncantourApiBase(): string {
  return `${getWordPressUrl()}/wp-json/incantour/v1`;
}

async function restFetch<T>(path: string, revalidate = 300): Promise<T> {
  const url = `${getWordPressRestBase()}/${path.replace(/^\//, "")}`;
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    next: { revalidate },
  });

  if (!response.ok) {
    throw new Error(`WordPress REST request failed (${response.status}) at ${url}`);
  }

  return response.json() as Promise<T>;
}

function featuredImage(entity: WordPressEntity): string | undefined {
  return entity._embedded?.["wp:featuredmedia"]?.[0]?.source_url;
}

function extractTerms(entity: WordPressEntity): WordPressTerm[] {
  if (!entity._embedded?.["wp:term"]) return [];
  return entity._embedded["wp:term"].flat();
}

function parseStringList(value: unknown): string[] {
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

function normalizeOfferConfig(
  entity: WordPressEntity<TourAcf>,
  terms: WordPressTerm[]
): TourOfferConfig {
  const raw = entity.offer_config ?? {};
  const acf = entity.acf ?? {};
  const fallbackTitle = entity.title?.rendered
    ? sanitizeHtml(entity.title.rendered, { allowedTags: [] }).trim()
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
            price: typeof srv.price === "number" && !Number.isNaN(srv.price) ? Math.max(0, srv.price) : Number(srv.price) || 0,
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
      : raw.duration_hours !== undefined && raw.duration_hours !== null && !Number.isNaN(Number(raw.duration_hours))
        ? Number(raw.duration_hours)
        : null;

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
    program:
      typeof raw.program === "string" && raw.program.trim()
        ? sanitizeWordPressHtml(raw.program)
        : "",
    enable_map: Boolean(raw.enable_map) && Boolean(raw.map_address || (raw.map_lat != null && raw.map_lng != null)),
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

function toTour(entity: WordPressEntity<TourAcf>): Tour {
  const terms = extractTerms(entity);
  return {
    ...entity,
    featuredImageUrl: featuredImage(entity),
    sanitizedContent: sanitizeWordPressHtml(entity.content?.rendered ?? ""),
    terms,
    offerConfig: normalizeOfferConfig(entity, terms),
  };
}

function toPost(entity: WordPressEntity): Post {
  return {
    ...entity,
    featuredImageUrl: featuredImage(entity),
    sanitizedContent: sanitizeWordPressHtml(entity.content?.rendered ?? ""),
    sanitizedExcerpt: sanitizeWordPressHtml(entity.excerpt?.rendered ?? ""),
    terms: extractTerms(entity),
  };
}

/* -------------------------------------------------------------------------- */
/*                                    TOURS                                   */
/* -------------------------------------------------------------------------- */

export async function getTours(perPage = 12): Promise<Tour[]> {
  const tours = await restFetch<WordPressEntity<TourAcf>[]>(`tour_package?per_page=${perPage}&_embed`);
  return tours.map(toTour);
}

export async function getTourById(id: string | number): Promise<Tour> {
  const tour = await restFetch<WordPressEntity<TourAcf>>(`tour_package/${id}?_embed`);
  return toTour(tour);
}

export async function getTourBySlug(slug: string): Promise<Tour | null> {
  try {
    const tours = await restFetch<WordPressEntity<TourAcf>[]>(`tour_package?slug=${encodeURIComponent(slug)}&_embed`);
    if (tours.length > 0 && tours[0]) {
      return toTour(tours[0]);
    }
    return null;
  } catch (error) {
    console.error(`Error fetching tour by slug ${slug}:`, error);
    return null;
  }
}

/**
 * Fetch a tour by slug or numeric ID with graceful fallback.
 * Checks if the identifier is numeric first, then tries slug.
 */
export async function getTour(slugOrId: string | number): Promise<Tour | null> {
  const isNumeric = typeof slugOrId === "number" || /^\d+$/.test(String(slugOrId).trim());
  if (isNumeric) {
    try {
      return await getTourById(slugOrId);
    } catch {
      // Fallback to checking slug in case of unexpected numeric slug
    }
  }

  // Try by slug
  const tourBySlug = await getTourBySlug(String(slugOrId));
  if (tourBySlug) return tourBySlug;

  // As a last attempt, try as ID if not already tried
  if (!isNumeric) {
    try {
      return await getTourById(slugOrId);
    } catch {
      return null;
    }
  }

  return null;
}

export async function getToursByIds(ids: number[], excludeId?: number): Promise<Tour[]> {
  const validIds = ids.filter((id) => Number.isFinite(id) && id > 0 && id !== excludeId);
  if (validIds.length === 0) return [];
  try {
    const packages = await restFetch<WordPressEntity<TourAcf>[]>(
      `tour_package?include=${validIds.join(",")}&orderby=include&_embed`
    );
    return packages.map(toTour);
  } catch (error) {
    console.error("Error fetching tours by IDs:", error);
    return [];
  }
}

export async function getRelatedPackages(limit = 3): Promise<Tour[]> {
  try {
    const packages = await restFetch<WordPressEntity<TourAcf>[]>(`tour_package?per_page=${limit}&_embed`);
    return packages.map(toTour);
  } catch (error) {
    console.error("Error fetching related packages:", error);
    return [];
  }
}

/* -------------------------------------------------------------------------- */
/*                                    POSTS                                   */
/* -------------------------------------------------------------------------- */

export async function getPosts(perPage = 12, page = 1): Promise<Post[]> {
  const posts = await restFetch<WordPressEntity[]>(`posts?per_page=${perPage}&page=${page}&_embed`);
  return posts.map(toPost);
}

export async function getPostById(id: string | number): Promise<Post> {
  const post = await restFetch<WordPressEntity>(`posts/${id}?_embed`);
  return toPost(post);
}

export async function getPostBySlug(slug: string): Promise<Post | null> {
  try {
    const posts = await restFetch<WordPressEntity[]>(`posts?slug=${encodeURIComponent(slug)}&_embed`);
    if (posts.length > 0 && posts[0]) {
      return toPost(posts[0]);
    }
    return null;
  } catch (error) {
    console.error(`Error fetching post by slug ${slug}:`, error);
    return null;
  }
}

/**
 * Fetch a post by slug or numeric ID with graceful fallback.
 * Checks if the identifier is numeric first, then tries slug.
 */
export async function getPost(slugOrId: string | number): Promise<Post | null> {
  const isNumeric = typeof slugOrId === "number" || /^\d+$/.test(String(slugOrId).trim());
  if (isNumeric) {
    try {
      return await getPostById(slugOrId);
    } catch {
      // Fallback to checking slug
    }
  }

  // Try by slug
  const postBySlug = await getPostBySlug(String(slugOrId));
  if (postBySlug) return postBySlug;

  // As a last attempt, try as ID if not already tried
  if (!isNumeric) {
    try {
      return await getPostById(slugOrId);
    } catch {
      return null;
    }
  }

  return null;
}


export type RelatedPostsResult = {
  posts: Post[];
  hasExactMatch: boolean;
};

export async function getRelatedPosts(
  tags: string | string[],
  limit = 3
): Promise<RelatedPostsResult> {
  try {
    const posts = await restFetch<WordPressEntity[]>("posts?per_page=12&_embed");
    const searchTags = (Array.isArray(tags) ? tags : tags.split(","))
      .map((t) => t.trim().toLowerCase().replace(/^#/, ""))
      .filter(Boolean);

    if (searchTags.length === 0) {
      // No tags provided: return random 3 posts with hasExactMatch false
      const shuffled = [...posts].sort(() => 0.5 - Math.random());
      return {
        posts: shuffled.slice(0, limit).map(toPost),
        hasExactMatch: false,
      };
    }

    const filtered = posts.filter((post) => {
      const terms = post._embedded?.["wp:term"]?.flat() || [];
      return terms.some((term) => {
        const termName = term.name?.toLowerCase() || "";
        const termSlug = term.slug?.toLowerCase() || "";
        return searchTags.some((cleanTag) => termName.includes(cleanTag) || termSlug.includes(cleanTag));
      });
    });

    if (filtered.length > 0) {
      return {
        posts: filtered.slice(0, limit).map(toPost),
        hasExactMatch: true,
      };
    }

    // No matching tags found: return random 3 posts with hasExactMatch false
    const shuffled = [...posts].sort(() => 0.5 - Math.random());
    return {
      posts: shuffled.slice(0, limit).map(toPost),
      hasExactMatch: false,
    };
  } catch (error) {
    console.error("Error fetching related posts:", error);
    return {
      posts: [],
      hasExactMatch: false,
    };
  }
}


/* -------------------------------------------------------------------------- */
/*                                    FAQS                                    */
/* -------------------------------------------------------------------------- */

const fallbackFAQs: FAQItem[] = [
  {
    id: 192,
    category: "Generale",
    question: "Che cos'è il Turismo delle Radici e come funziona il servizio Incantour?",
    answer:
      "<p>Il Turismo delle Radici è un viaggio emozionale dedicato a chi desidera ricostruire il legame con la propria cultura d'origine. Incantour vi accompagna nella ricerca genealogica, nella riscoperta della storia del cognome e nell'organizzazione di incontri con la comunità del borgo natio dei vostri antenati in Campania e in Italia.</p>",
  },
  {
    id: 193,
    category: "Generale",
    question: "Come posso prenotare un tour o richiedere un preventivo?",
    answer:
      "<p>Puoi compilare il form di prenotazione presente nella pagina del tour desiderato o nella sezione Contatti. Il nostro team elaborerà la richiesta e ti ricontatterà entro 24 ore.</p>",
  },
  {
    id: 194,
    category: "Generale",
    question: "Dove si trova la sede di Incantour e quali sono le indicazioni per raggiungervi?",
    answer:
      "<p>Siamo nel Centro Storico di Napoli, al 3° piano dello storico Palazzo Pignatelli di Monteleone (XVI secolo), in Calata Trinità Maggiore 53 (angolo Piazza del Gesù Nuovo, all'interno della Maison Degas). Siamo raggiungibili con la Metropolitana Linea 1 (fermata Dante) o in autobus (linea R2 o R1).</p>",
  },
];

export async function getFaqs(): Promise<FAQItem[]> {
  try {
    const url = `${getIncantourApiBase()}/faqs`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      next: { revalidate: 300 },
    });
    if (!res.ok) return fallbackFAQs;
    const data = await res.json();
    return Array.isArray(data) && data.length > 0 ? data : fallbackFAQs;
  } catch (error) {
    console.warn("Unable to fetch remote FAQs, using fallback FAQs", error);
    return fallbackFAQs;
  }
}

/* -------------------------------------------------------------------------- */
/*                               SEO EXTRACTION                               */
/* -------------------------------------------------------------------------- */

export function extractEntityMetadata(entity: WordPressEntity, defaultTitle = "IncanTour"): Metadata {
  const yoast = entity.yoast_head_json;
  const rawTitle = entity.title?.rendered ? sanitizeHtml(entity.title.rendered, { allowedTags: [] }) : "";
  const title = yoast?.title || (rawTitle ? `${rawTitle} | IncanTour` : defaultTitle);
  const rawExcerpt = entity.excerpt?.rendered ? sanitizeHtml(entity.excerpt.rendered, { allowedTags: [] }).trim() : "";
  const description = yoast?.description || yoast?.og_description || rawExcerpt || "Scopri itinerari esclusivi ed esperienze uniche con IncanTour.";
  const featured = featuredImage(entity);
  const ogImageUrl = yoast?.og_image?.[0]?.url || featured;

  return {
    title,
    description,
    openGraph: {
      title: yoast?.og_title || title,
      description,
      type: (yoast?.og_type as "article" | "website") || "website",
      images: ogImageUrl ? [{ url: ogImageUrl }] : undefined,
    },
    alternates: yoast?.canonical ? { canonical: yoast.canonical } : undefined,
  };
}

/* -------------------------------------------------------------------------- */
/*                               FORM SUBMISSIONS                             */
/* -------------------------------------------------------------------------- */

export async function submitBooking(data: BookingFormData) {
  const url = `${getCustomApiBase()}/submit-booking`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      name: data.name,
      email: data.email,
      tour: data.tour,
      date: data.date,
      quantity: data.quantity,
      total: String(data.total).replace(/[^0-9.]/g, ""),
      message: data.message || "",
    }),
    cache: "no-store",
  });
  if (!response.ok) {
    const errorJson = await response.json().catch(() => ({}));
    throw new Error(errorJson.message || `Booking failed (${response.status})`);
  }
  return response.json();
}

export async function submitGiftVoucher(data: GiftVoucherFormData) {
  const url = `${getCustomApiBase()}/submit-gift-voucher`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  if (!response.ok) {
    const errorJson = await response.json().catch(() => ({}));
    throw new Error(errorJson.message || `Gift voucher request failed (${response.status})`);
  }
  return response.json();
}

export async function submitContact(data: ContactFormData) {
  const primaryUrl = `${getIncantourApiBase()}/contact-request`;
  const fallbackUrl = `${getIncantourApiBase()}/wedding-request`;

  let response = await fetch(primaryUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });

  if (!response.ok) {
    response = await fetch(fallbackUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(data),
      cache: "no-store",
    });
  }

  return response.json();
}

export async function submitWedding(data: WeddingFormData) {
  const url = `${getIncantourApiBase()}/wedding-request`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  return response.json();
}

export async function submitRoots(data: RootsFormData) {
  const primaryUrl = `${getIncantourApiBase()}/roots-request`;
  const fallbackUrl = `${getIncantourApiBase()}/wedding-request`;

  let response = await fetch(primaryUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });

  if (!response.ok) {
    response = await fetch(fallbackUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(data),
      cache: "no-store",
    });
  }

  return response.json();
}

export async function submitGroup(data: GroupFormData) {
  const url = `${getIncantourApiBase()}/group-request`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  return response.json();
}
