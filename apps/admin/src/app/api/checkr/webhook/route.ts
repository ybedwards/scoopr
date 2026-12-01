import { checkrEventToUpdate } from "@scoopr/shared";
import { createHmac, timingSafeEqual } from "node:crypto";

import { createServiceClient } from "@/lib/supabase/service";

/**
 * Checkr calls this when an invitation or report changes. Point Checkr at
 * https://<admin site>/api/checkr/webhook (Checkr dashboard > Developer settings > Webhooks).
 * Checkr signs each call with an HMAC-SHA256 of the body, keyed with the API key.
 */
export async function POST(request: Request) {
  const key = process.env.CHECKR_API_KEY;
  if (!key) return new Response("Checkr is not configured", { status: 503 });

  const body = await request.text();
  const given = request.headers.get("x-checkr-signature") ?? "";
  const expected = createHmac("sha256", key).update(body).digest("hex");
  const ok =
    given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) return new Response("Bad signature", { status: 401 });

  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const update = checkrEventToUpdate(event as Parameters<typeof checkrEventToUpdate>[0]);
  if (!update) return new Response("ignored");

  const { error } = await createServiceClient()
    .from("scooper_applications")
    .update({
      background_check_status: update.status,
      ...(update.reportId ? { checkr_report_id: update.reportId } : {}),
    })
    .eq("checkr_candidate_id", update.candidateId);
  // A 500 makes Checkr retry later.
  if (error) return new Response(error.message, { status: 500 });
  return new Response("ok");
}
