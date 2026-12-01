import { CAN_START_IDENTITY } from "@scoopr/shared";

import { APP_URL, createIdentitySession } from "@/lib/stripe";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * The scooper app calls this to start an ID check. It sends the scooper's Supabase access
 * token, and gets back the Stripe link to open. The app runs on another site, so this
 * answers cross-site requests from it.
 */
const ALLOWED_ORIGINS = [APP_URL, "http://localhost:8081"];

function cors(request: Request): Record<string, string> {
  const origin = request.headers.get("origin");
  return origin && ALLOWED_ORIGINS.includes(origin)
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "authorization, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        Vary: "Origin",
      }
    : {};
}

function reply(request: Request, status: number, body: Record<string, string>) {
  return Response.json(body, { status, headers: cors(request) });
}

export function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: cors(request) });
}

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return reply(request, 401, { error: "Sign in again" });

  let db;
  try {
    db = createServiceClient();
  } catch {
    return reply(request, 503, { error: "ID checks aren't connected yet. Please try again later." });
  }
  const {
    data: { user },
  } = await db.auth.getUser(token);
  if (!user) return reply(request, 401, { error: "Sign in again" });

  const [{ data: profile }, { data: app }] = await Promise.all([
    db.from("profiles").select("phone_verified_at").eq("id", user.id).single(),
    db.from("scooper_applications").select("status, identity_status").eq("scooper_id", user.id).maybeSingle(),
  ]);
  if (!app) return reply(request, 400, { error: "Apply first" });
  if (!profile?.phone_verified_at) return reply(request, 400, { error: "Verify your cell phone number first" });
  if (app.status !== "pending" || !CAN_START_IDENTITY.includes(app.identity_status)) {
    return reply(request, 400, { error: "Your ID check is already done or being checked" });
  }

  try {
    const session = await createIdentitySession(user.id);
    const { error } = await db
      .from("scooper_applications")
      .update({
        identity_status: "started",
        identity_source: "stripe",
        identity_error: null,
        stripe_verification_session_id: session.id,
      })
      .eq("scooper_id", user.id);
    if (error) throw new Error(error.message);
    return reply(request, 200, { url: session.url });
  } catch (e) {
    return reply(request, 502, { error: e instanceof Error ? e.message : "Could not start the ID check" });
  }
}
