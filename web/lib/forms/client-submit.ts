const WORDPRESS_BASE =
  (process.env.NEXT_PUBLIC_WORDPRESS_URL || "https://staging.incantour.it/wordpress").replace(/\/$/, "");

export const formTargets = {
  booking: { base: "tourism", endpoint: "submit-booking" },
  "booking-confirm": { base: "tourism", endpoint: "confirm-booking" },
  "gift-voucher": { base: "tourism", endpoint: "submit-gift-voucher" },
  donation: { base: "incantour", endpoint: "donation-request", fallback: "contact-request" },
  contact: { base: "incantour", endpoint: "contact-request", fallback: "wedding-request" },
  wedding: { base: "incantour", endpoint: "wedding-request" },
  "lista-nozze": { base: "incantour", endpoint: "lista-nozze-request", fallback: "wedding-request" },
  group: { base: "incantour", endpoint: "group-request", fallback: "wedding-request" },
  roots: { base: "incantour", endpoint: "roots-request", fallback: "wedding-request" },
  "custom-trip": { base: "incantour", endpoint: "custom-trip-request", fallback: "wedding-request" },
} as const;

export type FormName = keyof typeof formTargets;

export async function submitForm(form: FormName, data: Record<string, unknown>): Promise<Response> {
  const target = formTargets[form];
  if (!target) {
    throw new Error(`Unknown form: ${form}`);
  }

  // Honeypot check on client
  if (data.website || data.hp_check || data.honeypot) {
    return new Response(JSON.stringify({ success: true, message: "Ricevuto." }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const base =
    target.base === "tourism"
      ? `${WORDPRESS_BASE}/wp-json/tourism/v1`
      : `${WORDPRESS_BASE}/wp-json/incantour/v1`;

  const primaryUrl = `${base}/${target.endpoint}`;
  const body = JSON.stringify(data);

  try {
    let res = await fetch(primaryUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body,
    });

    if (!res.ok && "fallback" in target && target.fallback) {
      console.warn(`Primary endpoint ${primaryUrl} failed (${res.status}), trying fallback...`);
      res = await fetch(`${base}/${target.fallback}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body,
      });
    }

    return res;
  } catch (err) {
    // If direct WordPress endpoint fails (e.g. adblocker), try /api/forms as backup if server exists
    try {
      const localRes = await fetch(`/api/forms/${form}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      return localRes;
    } catch {
      throw err;
    }
  }
}
