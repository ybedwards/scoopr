import { stripeIdentityEventToUpdate } from "@scoopr/shared";

import { verifyStripeSignature } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * Stripe calls this when an ID check changes. Point a Stripe webhook at
 * https://<admin site>/api/stripe/webhook with the identity.verification_session.* events.
 */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_IDENTITY_WEBHOOK_SECRET;
  if (!secret) return new Response("Stripe webhook is not configured", { status: 503 });

  const body = await request.text();
  if (!verifyStripeSignature(body, request.headers.get("stripe-signature") ?? "", secret)) {
    return new Response("Bad signature", { status: 401 });
  }

  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const update = stripeIdentityEventToUpdate(event as Parameters<typeof stripeIdentityEventToUpdate>[0]);
  if (!update) return new Response("ignored");

  // Only the scooper's latest session counts, so a late event from an old one changes nothing.
  const { error } = await createServiceClient()
    .from("scooper_applications")
    .update({ identity_status: update.status, identity_error: update.error })
    .eq("stripe_verification_session_id", update.sessionId)
    .neq("identity_status", "verified");
  // A 500 makes Stripe retry later.
  if (error) return new Response(error.message, { status: 500 });
  return new Response("ok");
}
