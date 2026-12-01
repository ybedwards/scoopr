import {
  FREQUENCY_LABELS,
  describeSchedule,
  formatCents,
  type PlanDetailsRow,
  type PlanStatus,
} from "@scoopr/shared";
import Link from "next/link";

import { cancelPlan, releasePlan } from "@/app/actions";
import { requireAdmin } from "@/lib/admin";

const TABS: { status: PlanStatus; label: string }[] = [
  { status: "open", label: "Waiting for a scooper" },
  { status: "active", label: "Active" },
  { status: "completed", label: "Done" },
  { status: "cancelled", label: "Cancelled" },
];

export default async function BookingsPage({ searchParams }: PageProps<"/bookings">) {
  const { supabase } = await requireAdmin();
  const requested = (await searchParams).status;
  const status = TABS.some((t) => t.status === requested) ? (requested as PlanStatus) : "open";

  const { data, error } = await supabase
    .from("plan_details")
    .select("*")
    .eq("status", status)
    .order("start_date", { ascending: true })
    .limit(200);
  const plans = (data ?? []) as PlanDetailsRow[];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">Bookings</h1>
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.status}
            href={`/bookings?status=${t.status}`}
            className={`rounded-full px-3 py-1 text-sm ${
              t.status === status ? "bg-brand text-white" : "bg-white border border-neutral-300"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {status === "open" ? (
        <p className="text-sm text-neutral-600">
          Approved scoopers see these as open jobs in the app when the yard is in one of their ZIP codes.
        </p>
      ) : null}
      {error ? <p className="text-red-700">{error.message}</p> : null}
      {plans.length === 0 ? <p className="text-neutral-600">Nothing here.</p> : null}
      {plans.map((plan) => (
        <section
          key={plan.id}
          className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">{plan.customer_name || plan.customer_email || "Customer"}</h2>
            <span className="text-sm text-neutral-600">
              Booked {new Date(plan.created_at).toLocaleDateString("en-US")}
            </span>
          </div>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div className="sm:col-span-2">
              <dt className="inline font-medium">Address: </dt>
              <dd className="inline">
                {[plan.address_line1, plan.address_line2, plan.city, plan.zip].filter(Boolean).join(", ")}
              </dd>
            </div>
            <div>
              <dt className="inline font-medium">Service: </dt>
              <dd className="inline">
                {FREQUENCY_LABELS[plan.frequency]}, {describeSchedule(plan.frequency, plan.preferred_day, plan.start_date)}
              </dd>
            </div>
            <div>
              <dt className="inline font-medium">First visit: </dt>
              <dd className="inline">{plan.start_date}</dd>
            </div>
            <div>
              <dt className="inline font-medium">Price: </dt>
              <dd className="inline">
                {formatCents(plan.per_visit_cents)} per visit (scooper earns {formatCents(plan.scooper_payout_cents)})
              </dd>
            </div>
            <div>
              <dt className="inline font-medium">Scooper: </dt>
              <dd className="inline">{plan.scooper_name ?? (plan.scooper_id ? "Assigned" : "None yet")}</dd>
            </div>
            {plan.customer_note ? (
              <div className="sm:col-span-2">
                <dt className="inline font-medium">Customer note: </dt>
                <dd className="inline">{plan.customer_note}</dd>
              </div>
            ) : null}
          </dl>
          {plan.status === "open" || plan.status === "active" ? (
            <div className="flex flex-wrap gap-2">
              {plan.status === "active" ? (
                <form action={releasePlan}>
                  <input type="hidden" name="planId" value={plan.id} />
                  <button className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-semibold">
                    Take off this scooper
                  </button>
                </form>
              ) : null}
              <form action={cancelPlan}>
                <input type="hidden" name="planId" value={plan.id} />
                <button className="rounded-md border border-red-300 px-4 py-2 text-sm font-semibold text-red-700">
                  Cancel booking
                </button>
              </form>
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
