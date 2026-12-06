"use client";

import { useEffect, useState } from "react";
import { normalizeTour } from "@/lib/wordpress/normalize";
import type { Tour, TourAcf, WordPressEntity } from "@/lib/wordpress/types";

const WORDPRESS_BASE = (
  process.env.NEXT_PUBLIC_WORDPRESS_URL || "https://staging.incantour.it/wordpress"
).replace(/\/$/, "");

/**
 * Provides SSR tours immediately and self-heals on the client from WordPress REST
 * whenever SSR returned no packages (or no matching category tours).
 */
export function useLiveToursFallback(initialTours: Tour[], needsRefresh: boolean): Tour[] {
  const [liveTours, setLiveTours] = useState<Tour[] | null>(null);

  useEffect(() => {
    if (!needsRefresh && initialTours.length > 0) return;

    let active = true;
    async function fetchToursFromWordPress() {
      try {
        const res = await fetch(
          `${WORDPRESS_BASE}/wp-json/wp/v2/tour_package?per_page=100&_embed`,
          { headers: { Accept: "application/json" } }
        );
        if (!res.ok) return;
        const data = (await res.json()) as WordPressEntity<TourAcf>[];
        if (!active || !Array.isArray(data)) return;
        setLiveTours(data.map((item) => normalizeTour(item)));
      } catch {
        // Keep initial SSR list if client fetch fails
      }
    }

    fetchToursFromWordPress();
    return () => {
      active = false;
    };
  }, [initialTours.length, needsRefresh]);

  return liveTours ?? initialTours;
}
