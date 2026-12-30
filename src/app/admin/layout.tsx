import { Suspense } from "react";

import { AdminTabs } from "./AdminTabs";
import { TodoBar } from "./TodoBar";
import { ViewLogger } from "./ViewLogger";
import { billingLockedNow, getAdminUser, getSuperadminUser } from "@/lib/admin";
import { loadAdminTodos, type Todo } from "@/lib/admin-todo";
import { requestNow } from "@/lib/request-now";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { readBillingLock } from "@/lib/billing-lock";
import { isPlatformOwner, loadMembership } from "@/lib/membership";
import { PaymentGate } from "./PaymentGate";
import { FillPreviews } from "./FillPreviews";
import { venueBrand } from "@/lib/brand-server";
import { foundingQuote, money, onboardingById } from "@/lib/plans";
import { CURRENT_SEASON } from "@/lib/signup-terms";

export const metadata = { robots: { index: false, follow: false } };

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Who's signed in, locked or not: a locked account still needs the lock
  // screen. Nothing else on this layout is loaded for it.
  const superadminAny = await getSuperadminUser({ evenIfLocked: true });
  const staff = superadminAny ?? (await getAdminUser({ evenIfLocked: true }));
  const lockedOut = Boolean(staff) && !isPlatformOwner(staff) && (await billingLockedNow());
  const superadmin = lockedOut ? null : superadminAny;
  /* The platform owner: the only account that sees Staff activity, and the
     only staff account whose page views aren't noted. */
  const isOwner = isPlatformOwner(staff);

  /**
   * Unanswered messages, counted for the nav badge.
   *
   * Only for superadmins, because only they can see the inbox — a count of
   * work somebody cannot open would be a nag with no button. A head-only
   * count, so it costs one cheap query on a layout that renders on every
   * admin page, and it fails to zero rather than breaking the panel.
   */
  let unreadInbox = 0;
  if (superadmin && isSupabaseConfigured()) {
    try {
      const { count } = await createSupabaseAdminClient()
        .from("contact_messages")
        .select("*", { count: "exact", head: true })
        .eq("status", "new");
      unreadInbox = count ?? 0;
    } catch {
      unreadInbox = 0;
    }
  }

  /* Tonight's night, or the next one coming: the Tonight menu follows its kind. */
  let nextNightKind: string | null = null;
  if (isSupabaseConfigured() && staff && !lockedOut) {
    try {
      const { data } = await createSupabaseAdminClient()
        .from("events")
        .select("kind")
        .neq("status", "cancelled")
        .eq("hidden", false)
        .gte("starts_at", new Date((await requestNow()) - 10 * 3_600_000).toISOString())
        .order("starts_at")
        .limit(1)
        .maybeSingle();
      nextNightKind = (data?.kind as string | undefined) ?? null;
    } catch {
      nextNightKind = null;
    }
  }

  /* What needs doing, for the bar on every page and the count on Home. */
  let todos: Todo[] = [];
  if (isSupabaseConfigured() && staff && !lockedOut) {
    try {
      todos = await loadAdminTodos(createSupabaseAdminClient(), await requestNow(), Boolean(superadmin));
    } catch {
      todos = [];
    }
  }

  /* The payment lock: a venue admin with a payment due sees the "payment
     needed" screen instead of the admin. Never the Open Decks team. */
  let lock: { payUrl: string | null; amount: string | null; note: string | null; venue: string } | null = null;
  let warning: {
    payUrl: string | null;
    amount: string | null;
    lockOn: string | null;
    savings: string | null;
    claim: string | null;
    team: boolean;
    /** Today is the last day to pay: the banner turns red. */
    lastDay: boolean;
  } | null = null;
  if (isSupabaseConfigured()) {
    const user = staff;
    if (user) {
      const state = await readBillingLock(await requestNow());
      // The warning shows to everyone, the Open Decks team included, so you
      // see what the venue sees; the lock never applies to the team.
      if (state.warning || (state.locked && isPlatformOwner(user))) {
        // A founding venue's banner says what its deal saves.
        const membership = state.buildPrice !== null ? await loadMembership() : null;
        const quote = membership?.founding ? foundingQuote(onboardingById(membership.onboardingId), state.buildPrice, CURRENT_SEASON) : null;
        warning = {
          payUrl: state.payUrl,
          amount: state.amount ?? (quote ? money(quote.total) : null),
          lockOn: state.locked ? "now (you're not locked: Open Decks team)" : state.lockOn,
          lastDay: state.lastDay && !state.claimPending,
          savings: quote && quote.savings > 0 ? money(quote.savings) : null,
          claim: state.claimPending ? (state.claimedBy ?? "Someone") : null,
          team: isPlatformOwner(user),
        };
      }
      if (state.locked && !isPlatformOwner(user)) {
        const membership = await loadMembership();
        lock = { payUrl: state.payUrl, amount: state.amount, note: state.note, venue: membership?.venueName ?? "Your venue" };
      }
    }
  }

  // This venue's details, for the email previews on any admin page.
  const brand = staff ? await venueBrand().catch(() => null) : null;

  return (
    // On a desktop the nav is a left sidebar and the pages flow beside it; on
    // a phone the nav renders as a compact top bar with a Menu button, and
    // this flex collapses to a plain column. min-w-0 keeps wide tables scrolling inside the pages
    // instead of pushing the sidebar off-screen.
    <div className="admin-ui lg:flex">
      {brand && <FillPreviews brand={brand} />}
      {staff && !isOwner && (
        <Suspense fallback={null}>
          <ViewLogger />
        </Suspense>
      )}
      <AdminTabs
        isSuperadmin={Boolean(superadmin)}
        ownerTabs={isOwner ? [{ href: "/admin/staff-activity", label: "Staff activity" }] : []}
        unreadInbox={unreadInbox}
        todoCount={todos.length}
        nextNightKind={nextNightKind}
      />
      <div className="min-w-0 flex-1">
        {warning && (
          <div
            role="alert"
            className={`border-b px-4 sm:px-6 lg:px-8 ${
              warning.lastDay ? "border-red-400 bg-red-700 py-3.5 text-white" : "border-gold/50 bg-gold/[0.14] py-2.5"
            }`}
          >
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-2">
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ${
                  warning.lastDay ? "animate-pulse bg-white text-red-700" : "bg-gold text-basement"
                }`}
              >
                {warning.lastDay ? "⚠ Last day to pay" : "Payment due"}
              </span>
              <span
                className={`min-w-0 flex-1 basis-48 leading-snug ${
                  warning.lastDay ? "text-base font-bold text-white" : "text-[0.9375rem] font-semibold text-bone"
                }`}
              >
                {warning.lastDay
                  ? `Today is the last day to pay ${warning.amount ?? "for Open Decks"}. If it isn't paid by midnight tonight, the Open Decks admin locks until it's paid. Tap Pay now: it takes about a minute.`
                  : warning.claim
                  ? warning.team
                    ? `${warning.claim} says they've paid ${warning.amount ?? ""}. Check your Cash App, then confirm it in Membership & billing.`
                    : "Thanks! Your payment is being confirmed by the Open Decks team. Nothing locks while they check."
                  : warning.lockOn && !warning.lockOn.startsWith("now")
                  ? `${warning.amount ?? "A payment"} for Open Decks is due by ${warning.lockOn}.${warning.savings ? ` Your founding deal saves you ${warning.savings}.` : ""} If it isn't paid by then, the Open Decks admin locks until it's paid. Once you've paid, allow up to 24 hours for it to show here.`
                  : warning.lockOn
                    ? `${warning.amount ?? "A payment"} for Open Decks is overdue. The admin is locked ${warning.lockOn}.`
                    : `${warning.amount ?? "A payment"} is due for Open Decks. The admin will be locked soon if it isn't paid.`}
              </span>
              {warning.claim ? (
                <a href="/admin/billing" className="inline-flex min-h-10 shrink-0 items-center rounded-full bg-gold px-4 text-sm font-bold text-basement">
                  {warning.team ? "Confirm →" : "See billing"}
                </a>
              ) : warning.payUrl ? (
                <a
                  href="/admin/billing/pay"
                  className={`inline-flex shrink-0 items-center rounded-full font-bold ${
                    warning.lastDay
                      ? "min-h-12 bg-white px-6 text-base text-red-700 shadow-lg"
                      : "min-h-10 bg-gold px-4 text-sm text-basement"
                  }`}
                >
                  Pay now →
                </a>
              ) : (
                <a href="/admin/billing" className="shrink-0 text-sm text-bone underline underline-offset-4">
                  See billing
                </a>
              )}
            </div>
          </div>
        )}
        <TodoBar todos={todos} />
        <PaymentGate lock={lock}>{children}</PaymentGate>
      </div>
    </div>
  );
}
