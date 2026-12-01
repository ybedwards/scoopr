import "server-only";

/**
 * Minimal Checkr client. Set these in the Vercel project (never in the repo):
 *   CHECKR_API_KEY  - secret API key from the Checkr dashboard (Account settings > Developer settings)
 *   CHECKR_PACKAGE  - the package slug to run, e.g. "tasker_standard" (Checkr dashboard > Packages)
 *   CHECKR_API_BASE - optional; defaults to https://api.checkr.com/v1
 */
const API_BASE = process.env.CHECKR_API_BASE ?? "https://api.checkr.com/v1";

export function checkrConfigured(): boolean {
  return !!process.env.CHECKR_API_KEY && !!process.env.CHECKR_PACKAGE;
}

async function checkr<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const key = process.env.CHECKR_API_KEY;
  if (!key) throw new Error("Checkr is not connected yet (CHECKR_API_KEY is missing)");
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      // Checkr uses the API key as the basic-auth username with an empty password.
      Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string | string[] };
  if (!res.ok) {
    const detail = Array.isArray(json.error) ? json.error.join(", ") : json.error;
    throw new Error(`Checkr: ${detail ?? res.statusText}`);
  }
  return json;
}

function splitName(fullName: string): { first_name: string; last_name: string } {
  const parts = fullName.trim().split(/\s+/);
  const last = parts.length > 1 ? parts.pop()! : "";
  return { first_name: parts.join(" ") || fullName.trim(), last_name: last };
}

/**
 * Creates a Checkr candidate and emails them an invitation. Checkr's own form collects
 * their consent, Social Security number and date of birth, so Scoopr never sees them.
 */
export async function inviteToBackgroundCheck(person: { fullName: string; email: string }) {
  const candidate = await checkr<{ id: string }>("/candidates", {
    email: person.email,
    ...splitName(person.fullName),
  });
  const invitation = await checkr<{ id: string; invitation_url: string }>("/invitations", {
    candidate_id: candidate.id,
    package: process.env.CHECKR_PACKAGE,
    work_locations: [{ country: "US", state: "PA", city: "Philadelphia" }],
  });
  return { candidateId: candidate.id, invitationUrl: invitation.invitation_url };
}
