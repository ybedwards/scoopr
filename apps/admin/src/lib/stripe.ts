import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Minimal Stripe Identity client. Set these in the Vercel project (never in the repo):
 *   STRIPE_SECRET_KEY               - Stripe dashboard > Developers > API keys > Secret key
 *   STRIPE_IDENTITY_WEBHOOK_SECRET  - signing secret of the webhook pointed at /api/stripe/webhook
 *   SCOOPR_APP_URL                  - optional; where Stripe sends the scooper back. Defaults to
 *                                     https://scoopr-app.vercel.app
 */
export const APP_URL = process.env.SCOOPR_APP_URL ?? "https://scoopr-app.vercel.app";

export function stripeIdentityConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

/**
 * Starts a Stripe-hosted ID check: the scooper photographs their driver's license or state ID
 * and takes a live selfie, and Stripe confirms the ID is genuine and the face matches.
 * Returns the session id and the link to send the scooper to.
 */
export async function createIdentitySession(scooperId: string): Promise<{ id: string; url: string }> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("ID checks aren't connected yet. Please try again later.");
  const form = new URLSearchParams({
    type: "document",
    "options[document][allowed_types][0]": "driving_license",
    "options[document][allowed_types][1]": "id_card",
    "options[document][require_live_capture]": "true",
    "options[document][require_matching_selfie]": "true",
    "metadata[scooper_id]": scooperId,
    client_reference_id: scooperId,
    return_url: `${APP_URL}/scooper`,
  });
  const res = await fetch("https://api.stripe.com/v1/identity/verification_sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !json.id || !json.url) {
    throw new Error(`Stripe: ${json.error?.message ?? res.statusText}`);
  }
  return { id: json.id, url: json.url };
}

/**
 * Checks Stripe's webhook signature header ("t=<time>,v1=<hex>,...") against the raw body.
 * See https://docs.stripe.com/webhooks#verify-manually.
 */
export function verifyStripeSignature(
  body: string,
  header: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): boolean {
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const timestamp = Number(parts.find(([k]) => k === "t")?.[1]);
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!Number.isFinite(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return signatures.some(
    (s) => s.length === expected.length && timingSafeEqual(Buffer.from(s), Buffer.from(expected)),
  );
}
