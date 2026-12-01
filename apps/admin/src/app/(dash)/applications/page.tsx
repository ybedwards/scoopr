import {
  BACKGROUND_CHECK_LABELS,
  CAN_SEND_CHECK,
  DAY_LABELS,
  IDENTITY_LABELS,
  SCOOPER_IDS_BUCKET,
  approvalBlocker,
  type ApplicationStatus,
  type ScooperApplicationAdminRow,
} from "@scoopr/shared";
import Link from "next/link";

import { recordManualCheck, recordManualIdentity, sendBackgroundCheck, setApplicationStatus } from "@/app/actions";
import { requireAdmin } from "@/lib/admin";
import { checkrConfigured } from "@/lib/checkr";

const TABS: { status: ApplicationStatus; label: string }[] = [
  { status: "pending", label: "Waiting for review" },
  { status: "approved", label: "Approved" },
  { status: "rejected", label: "Rejected" },
  { status: "deactivated", label: "Deactivated" },
];

const ACTIONS: Record<ApplicationStatus, { status: ApplicationStatus; label: string; primary?: boolean }[]> = {
  pending: [
    { status: "approved", label: "Approve", primary: true },
    { status: "rejected", label: "Reject" },
  ],
  approved: [{ status: "deactivated", label: "Deactivate" }],
  rejected: [{ status: "approved", label: "Approve", primary: true }],
  deactivated: [{ status: "approved", label: "Reactivate", primary: true }],
};

export default async function ApplicationsPage({ searchParams }: PageProps<"/applications">) {
  const { supabase } = await requireAdmin();
  const requested = (await searchParams).status;
  const status = TABS.some((t) => t.status === requested) ? (requested as ApplicationStatus) : "pending";

  const { data, error } = await supabase
    .from("scooper_applications_admin")
    .select("*")
    .eq("status", status)
    .order("submitted_at", { ascending: true });
  const apps = (data ?? []) as ScooperApplicationAdminRow[];

  // Short-lived links to view each uploaded ID.
  const idPaths = apps.map((a) => a.id_document_path).filter((p): p is string => !!p);
  const { data: signed } = idPaths.length
    ? await supabase.storage.from(SCOOPER_IDS_BUCKET).createSignedUrls(idPaths, 60 * 30)
    : { data: [] };
  const idUrl = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const checkrReady = checkrConfigured();

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">Scooper applications</h1>
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.status}
            href={`/applications?status=${t.status}`}
            className={`rounded-full px-3 py-1 text-sm ${
              t.status === status ? "bg-brand text-white" : "bg-white border border-neutral-300"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {error ? <p className="text-red-700">{error.message}</p> : null}
      {apps.length === 0 ? <p className="text-neutral-600">Nothing here.</p> : null}
      {apps.map((app) => (
        <section
          key={app.scooper_id}
          className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">{app.full_name || "No name"}</h2>
            <span className="text-sm text-neutral-600">
              Applied {new Date(app.submitted_at).toLocaleDateString("en-US")}
            </span>
          </div>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div>
              <dt className="inline font-medium">Email: </dt>
              <dd className="inline">{app.email ?? "None"}</dd>
            </div>
            <div>
              <dt className="inline font-medium">Phone: </dt>
              <dd className="inline">
                {app.phone ?? "None"}
                {app.phone ? (app.phone_verified_at ? " (verified)" : " (not verified)") : ""}
              </dd>
            </div>
            <div>
              <dt className="inline font-medium">Days: </dt>
              <dd className="inline">{app.available_days.map((d) => DAY_LABELS[d]).join(", ") || "None"}</dd>
            </div>
            <div>
              <dt className="inline font-medium">Visits per day: </dt>
              <dd className="inline">up to {app.max_visits_per_day}</dd>
            </div>
            <div>
              <dt className="inline font-medium">Own tools: </dt>
              <dd className="inline">{app.has_tools ? "Yes" : "No"}</dd>
            </div>
            <div>
              <dt className="inline font-medium">Transport: </dt>
              <dd className="inline">{app.has_vehicle ? "Yes" : "No"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="inline font-medium">ZIP codes ({app.service_zips.length}): </dt>
              <dd className="inline">{app.service_zips.join(", ")}</dd>
            </div>
            {app.review_note ? (
              <div className="sm:col-span-2">
                <dt className="inline font-medium">Note: </dt>
                <dd className="inline">{app.review_note}</dd>
              </div>
            ) : null}
          </dl>
          <div className="flex flex-col gap-2 rounded-lg bg-neutral-50 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
              <span>
                <span className="font-medium">Cell phone: </span>
                {app.phone_verified_at ? "Verified" : "Not verified"}
              </span>
              <span>
                <span className="font-medium">ID check: </span>
                {IDENTITY_LABELS[app.identity_status]}
                {app.identity_source === "manual" ? " (checked by an admin)" : ""}
                {app.identity_status === "verified" && app.identity_source === "stripe" ? (
                  <>
                    {" "}
                    <a
                      href={`https://dashboard.stripe.com/identity/verification-sessions/${app.stripe_verification_session_id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-brand underline"
                    >
                      View in Stripe
                    </a>
                  </>
                ) : null}
              </span>
              {app.id_document_path && idUrl.get(app.id_document_path) ? (
                <a href={idUrl.get(app.id_document_path)!} target="_blank" rel="noreferrer" className="text-brand underline">
                  View uploaded ID photo
                </a>
              ) : null}
              <span>
                <span className="font-medium">Background check: </span>
                {BACKGROUND_CHECK_LABELS[app.background_check_status]}
                {app.background_check_source === "manual" ? " (recorded by an admin)" : ""}
              </span>
            </div>
            {app.identity_error ? <p>Stripe said: {app.identity_error}</p> : null}
            {app.identity_status !== "verified" && app.status !== "rejected" ? (
              <details>
                <summary className="cursor-pointer text-neutral-600">Checked their ID in person?</summary>
                <form action={recordManualIdentity} className="mt-2 flex flex-wrap gap-2">
                  <input type="hidden" name="scooperId" value={app.scooper_id} />
                  <input
                    name="note"
                    required
                    placeholder="How and when, e.g. saw PA license in person on Dec 3"
                    className="min-w-0 flex-1 rounded-md border border-neutral-300 px-3 py-2"
                  />
                  <button className="rounded-md border border-neutral-300 px-4 py-2 font-semibold">
                    Mark ID verified
                  </button>
                </form>
              </details>
            ) : null}
            {app.background_check_status === "needs_review" ? (
              <p>
                Checkr found something to review. Decide in the{" "}
                <a href="https://dashboard.checkr.com" target="_blank" rel="noreferrer" className="text-brand underline">
                  Checkr dashboard
                </a>
                , which walks you through the legally required notice steps before you reject anyone.
              </p>
            ) : null}
            {CAN_SEND_CHECK.includes(app.background_check_status) && app.status !== "rejected" ? (
              <div className="flex flex-wrap items-center gap-2">
                {checkrReady ? (
                  <form action={sendBackgroundCheck}>
                    <input type="hidden" name="scooperId" value={app.scooper_id} />
                    <button className="rounded-md bg-brand px-4 py-2 font-semibold text-white">
                      Send Checkr background check
                    </button>
                  </form>
                ) : (
                  <span className="text-neutral-600">Checkr isn&apos;t connected yet, so checks can&apos;t be sent from here.</span>
                )}
                <details>
                  <summary className="cursor-pointer text-neutral-600">Checked them another way?</summary>
                  <form action={recordManualCheck} className="mt-2 flex flex-wrap gap-2">
                    <input type="hidden" name="scooperId" value={app.scooper_id} />
                    <input
                      name="note"
                      required
                      placeholder="Where and when, e.g. GoodHire report on Dec 3"
                      className="min-w-0 flex-1 rounded-md border border-neutral-300 px-3 py-2"
                    />
                    <button className="rounded-md border border-neutral-300 px-4 py-2 font-semibold">
                      Record clear check
                    </button>
                  </form>
                </details>
              </div>
            ) : null}
          </div>
          <form action={setApplicationStatus} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="scooperId" value={app.scooper_id} />
            <input
              name="note"
              placeholder="Note to the scooper (optional)"
              defaultValue={app.review_note ?? ""}
              className="min-w-0 flex-1 rounded-md border border-neutral-300 px-3 py-2 text-sm"
            />
            {ACTIONS[app.status].map((a) => {
              const blocked = a.status === "approved" ? approvalBlocker(app) : null;
              return (
                <button
                  key={a.status}
                  name="status"
                  value={a.status}
                  disabled={!!blocked}
                  title={blocked ?? undefined}
                  className={`rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-40 ${
                    a.primary ? "bg-brand text-white" : "border border-neutral-300"
                  }`}
                >
                  {a.label}
                </button>
              );
            })}
            {approvalBlocker(app) && ACTIONS[app.status].some((a) => a.status === "approved") ? (
              <span className="text-sm text-neutral-600">{approvalBlocker(app)}</span>
            ) : null}
          </form>
        </section>
      ))}
    </div>
  );
}
