import Link from "next/link";
import { redirect } from "next/navigation";

import { isSupabaseConfigured } from "@/lib/data";
import { loadMembership, loadUsage, seasonFinalDate } from "@/lib/membership";
import { readBillingLock } from "@/lib/billing-lock";
import { getAdminUser } from "@/lib/admin";
import { isPlatformOwner } from "@/lib/membership";
import { ConfirmPaidButtons, ConnectStripe, ReportPaidButton, SetupCashAppCheck, UndoPaidButton } from "./BillingButtons";
import { inboundToken } from "@/lib/crypto";
import { receiptDate } from "@/lib/billing-receipt";
import { venueBrand } from "@/lib/brand-server";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { MAIN_PLANS, ONBOARDING, PAY_WAYS, foundingQuote, money, onboardingById, payOptions, payWayLabel, perWord, planById } from "@/lib/plans";
import { requestNow } from "@/lib/request-now";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { AdminPage, Panel } from "../Chrome";
import { ownerOnly } from "../OwnerOnly";

export const dynamic = "force-dynamic";
export const metadata = { title: "Membership & billing", robots: { index: false } };

/**
 * Membership & billing: the venue's Open Decks plan, what it includes, what
 * this season has used, and every plan and onboarding option with prices.
 *
 * Show-only for now: no card is taken through the site. Prices come from
 * src/lib/plans.ts, the venue's deal from the membership table (0045).
 */
export default async function BillingPage() {
  if (!isSupabaseConfigured()) redirect("/admin");
  const blocked = await ownerOnly("/admin/billing", "Membership & billing", { evenIfLocked: true });
  // The Open Decks team confirms payments; venue admins report them.
  const team = isPlatformOwner(await getAdminUser({ evenIfLocked: true }));
  // The automatic Cash App check's settings (team only).
  let inboundDomain: string | null = null;
  let inboundLast: { outcome: string; subject?: string } | null = null;
  let stripeConnected = false;
  let stripeLast: { outcome: string; at: string; test?: boolean } | null = null;
  if (team) {
    const { data } = await createSupabaseAdminClient()
      .from("site_copy")
      .select("key, value")
      .in("key", ["billing.inbound_domain", "billing.inbound_last", "billing.stripe_secret", "billing.stripe_last"]);
    stripeConnected =
      Boolean(data?.find((r) => r.key === "billing.stripe_secret")?.value) || Boolean(process.env.STRIPE_WEBHOOK_SECRET);
    try {
      stripeLast = JSON.parse((data?.find((r) => r.key === "billing.stripe_last")?.value as string | undefined) ?? "null");
    } catch {
      stripeLast = null;
    }
    inboundDomain = (data?.find((r) => r.key === "billing.inbound_domain")?.value as string | undefined)?.trim() || null;
    try {
      inboundLast = JSON.parse((data?.find((r) => r.key === "billing.inbound_last")?.value as string | undefined) ?? "null");
    } catch {
      inboundLast = null;
    }
  }
  if (blocked) return blocked;

  const now = await requestNow();
  const [lock, membership, usage, finalAt] = await Promise.all([
    readBillingLock(),
    loadMembership(),
    loadUsage(CURRENT_SEASON, now),
    seasonFinalDate(CURRENT_SEASON),
  ]);
  const plan = planById(membership?.planId) ?? planById("pro")!;
  const discount = membership?.discountPct ?? 0;
  const freeThrough = membership?.freeThroughSeason ?? null;
  const free = freeThrough !== null && CURRENT_SEASON <= freeThrough;
  const onboarding = onboardingById(membership?.onboardingId);
  const venue = membership?.venueName ?? "your venue";
  // "included" was the first word for it; both mean they pay nothing.
  // A founding build price (billing.build_price) turns the deal into a quote:
  // the build at its founding price plus the Season Pass, against standard.
  const quote = membership?.founding ? foundingQuote(onboarding, lock.buildPrice, CURRENT_SEASON) : null;
  const buildPrice = quote ? quote.rows[0]!.price : null;
  const waived =
    buildPrice === 0 ||
    (buildPrice === null && (membership?.onboardingStatus === "waived" || membership?.onboardingStatus === "included"));
  const foundingBuild = buildPrice !== null && buildPrice > 0;
  const finalDay = finalAt
    ? new Date(finalAt).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "long", month: "long", day: "numeric" })
    : null;

  const tile = "rounded-xl border border-bone/10 bg-basement/40 px-4 py-3";
  const pill = "inline-flex items-center rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide";

  return (
    <AdminPage
      title="Membership & billing"
      intro="Your Open Decks plan, what it includes, and what this season has used. No payment is taken through the site."
    >
      {lock.paid && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-acid/50 bg-acid/[0.08] px-5 py-3">
          <p className="text-base font-bold text-acid">
            ✓ Paid. Thank you!{" "}
            <Link href="/admin/billing/receipt" className="text-sm font-semibold text-bone underline underline-offset-4">
              View receipt
            </Link>
          </p>
          {team && <UndoPaidButton />}
        </div>
      )}

      {team && (
        <Panel
          title={stripeConnected ? "Stripe: connected ✓" : "Connect Stripe"}
          hint="Only the Open Decks team sees this. When a venue pays through Stripe, the site marks it paid and sends the receipt by itself, renewals too."
          collapsible
          open={!stripeConnected}
        >
          <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm leading-relaxed text-bone">
            <li>
              In Stripe, open <span className="font-semibold">Developers → Webhooks → Add destination</span> (or{" "}
              <span className="font-semibold">Add endpoint</span>).
            </li>
            <li>
              Pick these events: <code className="text-acid">checkout.session.completed</code>,{" "}
              <code className="text-acid">checkout.session.async_payment_succeeded</code> and{" "}
              <code className="text-acid">invoice.paid</code>.
            </li>
            <li>
              Endpoint URL:
              <code className="mt-1 block break-all rounded-lg bg-basement px-3 py-2 text-acid">{`${(await venueBrand()).site}/api/billing/stripe`}</code>
            </li>
            <li>
              Save it, then on the webhook&apos;s page tap <span className="font-semibold">Signing secret → Reveal</span>, copy it
              and paste it here:
              <div className="mt-2">
                <ConnectStripe connected={stripeConnected} />
              </div>
            </li>
            <li>
              <span className="font-semibold">That&apos;s it.</span> A payment of at least {lock.amount ?? "the amount due"} marks it
              paid, sends the receipt and emails you. What Stripe last sent shows here. If it ever gets one wrong, tap Undo.
            </li>
          </ol>
          {stripeLast && (
            <p className="mt-3 text-sm text-bone-dim">
              Last from Stripe ({receiptDate(stripeLast.at)}): <span className="text-bone">{stripeLast.outcome}</span>
            </p>
          )}
        </Panel>
      )}

      {team && (
        <Panel
          title="Automatic Cash App check"
          hint="Only the Open Decks team sees this. Forward your Cash App receipts to the site and it marks the payment paid by itself."
          collapsible
          open={!inboundDomain}
        >
          <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm leading-relaxed text-bone">
            <li>
              <span className="font-semibold">Connect the site to Resend</span> (once).
              <div className="mt-2">
                <SetupCashAppCheck needsDomain={!inboundDomain} />
              </div>
            </li>
            <li>
              <span className="font-semibold">Forward Cash App receipts to this private address:</span>
              {inboundDomain ? (
                <code className="mt-1 block break-all rounded-lg bg-basement px-3 py-2 text-acid">
                  cashapp-{inboundToken()}@{inboundDomain}
                </code>
              ) : (
                <span className="block text-bone-dim">It shows here once step 1 is done.</span>
              )}
              <span className="mt-1 block text-bone-dim">
                In iCloud Mail (icloud.com → Mail → ⚙ → Settings → Rules → Add a rule): if a message is from{" "}
                <strong>cash@square.com</strong>, forward it to the address above. Keep it to Cash App receipts only.
              </span>
            </li>
            <li>
              <span className="font-semibold">That&apos;s it.</span> A receipt for exactly {lock.amount ?? "the amount due"} marks it
              paid and emails you; anything else is ignored. If it ever gets one wrong, tap Undo above.
            </li>
          </ol>
          {inboundLast && (
            <p className="mt-3 text-sm text-bone-dim">
              Last forwarded email: <span className="text-bone">{inboundLast.outcome}</span>
              {inboundLast.subject ? ` (“${inboundLast.subject}”)` : ""}
            </p>
          )}
        </Panel>
      )}

      {(lock.locked || lock.warning) && (
        <div role="alert" className="rounded-2xl border-2 border-gold bg-gold/[0.1] px-5 py-4">
          <p className="text-lg font-bold text-gold">
            {lock.claimPending ? "Payment reported" : "Payment due"}
            {lock.amount ? `: ${lock.amount}` : ""}
            {lock.lockOn && !lock.claimPending ? ` · deadline ${lock.lockOn}` : ""}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-bone">
            {lock.claimPending
              ? `${lock.claimedBy ?? "Someone"} said it's paid. The Open Decks team is confirming it; nothing locks while they check.`
              : lock.locked
                ? "The admin is paused until it's paid."
                : lock.lockOn
                  ? `Please pay by the end of ${lock.lockOn}. If it isn't paid by then, the admin locks until it is.`
                  : "Please pay soon: the admin locks if it isn't paid."}
            {lock.note && !lock.claimPending ? ` ${lock.note}` : ""}
          </p>
          {!lock.claimPending && (
            <p className="mt-1 text-sm font-semibold text-bone">Once you&apos;ve paid, allow up to 24 hours for it to show here.</p>
          )}
          <div className="mt-3 flex flex-wrap items-start gap-2">
            {!lock.claimPending &&
              (lock.payUrl ? (
                <a
                  href="/admin/billing/pay"
                  className="inline-flex min-h-11 items-center rounded-full bg-haze px-6 text-base font-bold text-basement hover:opacity-90"
                >
                  Pay now
                </a>
              ) : (
                <p className="text-sm font-semibold text-bone">Contact the Open Decks team to pay.</p>
              ))}
            {!lock.claimPending && !team && <ReportPaidButton />}
          </div>
          {team && (
            <div className="mt-4 rounded-xl border border-acid/40 bg-basement/40 p-3">
              <p className="mb-2 text-sm text-bone">
                <strong>Open Decks team:</strong>{" "}
                {lock.claimPending
                  ? "they say they've paid. Check your Cash App, then:"
                  : "once the money is in your Cash App:"}
              </p>
              <ConfirmPaidButtons claimed={lock.claimPending} />
            </div>
          )}
        </div>
      )}

      <Panel title="Your plan">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-2xl font-bold text-bone">{plan.name}</p>
            {membership?.founding && <span className={`${pill} bg-acid text-basement`}>Founding venue</span>}
            {free && <span className={`${pill} bg-haze text-basement`}>Free through Season {freeThrough}</span>}
          </div>

          {membership?.founding && (
            <div className="rounded-xl border-2 border-acid/60 bg-acid/[0.06] p-4">
              <p className={`${pill} bg-acid text-basement`}>Founding venue deal · {venue} only</p>
              {quote && foundingBuild ? (
                <>
                  <p className="mt-3 max-w-prose text-base leading-relaxed text-bone">
                    Thank you for being the first venue on Open Decks. As our founding venue, {venue} gets founding prices no
                    other venue will:
                  </p>
                  <div className="mt-3 overflow-hidden rounded-xl border border-bone/10">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-basement/50 text-xs uppercase tracking-wide text-bone-dim">
                        <tr>
                          <th className="px-3 py-2 font-semibold">For Season {CURRENT_SEASON}</th>
                          <th className="px-3 py-2 font-semibold">Standard</th>
                          <th className="px-3 py-2 font-semibold">Founding price</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-bone/10">
                        {quote.rows.map((r) => (
                          <tr key={r.key}>
                            <td className="px-3 py-2.5 align-top">
                              <span className="block font-semibold text-bone">{r.name}</span>
                              <span className="block text-xs text-bone-dim">{r.what}</span>
                            </td>
                            <td className="px-3 py-2.5 align-top text-bone-dim">
                              <s>{r.standardNote}</s>
                            </td>
                            <td className="px-3 py-2.5 align-top">
                              <span className="block text-base font-bold text-bone">{money(r.price)}</span>
                              <span className="text-xs font-bold text-acid">{r.pctOff}% off</span>
                            </td>
                          </tr>
                        ))}
                        <tr className="bg-acid/[0.06]">
                          <td className="px-3 py-2.5 font-bold text-bone">Total for Season {CURRENT_SEASON}</td>
                          <td className="px-3 py-2.5 text-bone-dim">
                            <s>{money(quote.standardTotal)}</s>
                          </td>
                          <td className="px-3 py-2.5 text-lg font-black text-bone">{money(quote.total)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-3 text-lg font-black text-acid">You save {money(quote.savings)}.</p>
                </>
              ) : (
              <p className="mt-3 max-w-prose text-base leading-relaxed text-bone">
                Thank you for being the first venue on Open Decks.{" "}
                {discount > 0 ? (
                  <>
                    As the founding venue, {venue}&apos;s plan is{" "}
                    {free ? (
                      <>
                        <strong>free through the end of Season {freeThrough}</strong>
                        {finalDay ? <> (the Final Remix is {finalDay})</> : null}. After that, {venue} keeps{" "}
                        <strong>{discount}% off every plan for as long as it stays</strong>.
                      </>
                    ) : (
                      <strong>{discount}% off every plan for as long as it stays</strong>
                    )}
                    {free ? null : "."}
                  </>
                ) : (
                  <>
                    As the founding venue, {venue}&apos;s{" "}
                    <strong>
                      {onboarding?.name ?? "site build"}
                      {onboarding ? ` (${onboarding.from ? "from " : ""}${money(onboarding.price)})` : ""} is waived
                    </strong>
                    . Plans are at the standard prices below.
                  </>
                )}
              </p>
              )}
              <p className="mt-1 text-sm text-bone-dim">
                This deal is only for {venue}. Other venues pay the standard prices under All plans.
              </p>

              {discount > 0 && !membership.billingChoice && (
                <div className="mt-4">
                  <p className="mb-2 text-sm font-semibold text-bone">
                    {venue}&apos;s founding prices for Pro{free ? ` from Season ${(freeThrough ?? CURRENT_SEASON) + 1}` : ""}, three ways to pay:
                  </p>
                  <ul className="grid gap-3 sm:grid-cols-3">
                    {payOptions(discount).map(({ plan: p, price, full }) => (
                      <li key={p.id} className={`${tile} ${p.id === "season_pass" ? "border-haze/50" : ""}`}>
                        <p className="text-sm font-semibold text-bone-dim">Pro, {payWayLabel(p.id).toLowerCase()}</p>
                        <p className="mt-1 text-2xl font-bold text-bone">
                          {money(price)}
                          <span className="text-base font-normal text-bone-dim">{perWord(p.per)}</span>
                        </p>
                        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-bone-dim">
                          <span className={`${pill} bg-acid text-basement`}>Founding price</span>
                          <span>
                            Standard <s>{money(full)}</s>
                          </span>
                        </p>
                        {p.id === "season_pass" && <p className="mt-1 text-sm text-acid">Best for 3-month seasons</p>}
                        {p.id === "annual" && <p className="mt-1 text-sm text-acid">Best for 3+ seasons a year</p>}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-sm text-bone-dim">
                    Nothing to do yet. No card is needed, and nothing is charged through the site.
                  </p>
                </div>
              )}
            </div>
          )}

          {membership?.billingChoice && (
            <p className="text-base text-bone">
              Paying: <strong>{payWayLabel(membership.billingChoice)}</strong>
              {membership.renewsOn ? ` · renews ${membership.renewsOn}` : ""}
            </p>
          )}

          <div>
            <p className="mb-2 text-sm font-semibold text-bone">Included</p>
            <ul className="grid gap-x-6 gap-y-1.5 text-sm text-bone sm:grid-cols-2">
              {plan.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <span aria-hidden="true" className="text-acid">✓</span>
                  {f}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Panel>

      {onboarding && (
        <Panel title="Onboarding">
          {foundingBuild ? (
            <div className="rounded-xl border-2 border-acid bg-acid/[0.08] p-5 sm:p-6">
              <p className={`${pill} bg-acid text-basement`}>
                Founding price for {venue} · {quote!.rows[0]!.pctOff}% off
              </p>
              <div className="mt-3 flex flex-wrap items-end gap-x-5 gap-y-2">
                <p className="text-3xl font-bold text-bone-dim line-through decoration-gold decoration-[3px] sm:text-4xl">
                  {onboarding.from ? "from " : ""}
                  {money(onboarding.price)}
                </p>
                <p className="text-5xl font-black leading-none text-acid sm:text-6xl">{money(buildPrice!)}</p>
              </div>
              <p className="mt-3 text-xl font-bold text-bone">{onboarding.name}: founding price</p>
              <p className="mt-1 max-w-prose text-base leading-relaxed text-bone">
                {venue}&apos;s site is a {onboarding.name}, which other venues pay {onboarding.from ? "from " : ""}
                <strong>{money(onboarding.price)}</strong> for. As the founding venue, {venue} pays{" "}
                <strong>{money(buildPrice!)}</strong>.
              </p>
              <ul className="mt-3 grid gap-x-6 gap-y-1 text-sm text-bone sm:grid-cols-2">
                {onboarding.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <span aria-hidden="true" className="text-acid">✓</span>
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          ) : waived ? (
            <div className="relative overflow-hidden rounded-xl border-2 border-acid bg-acid/[0.08] p-5 sm:p-6">
              <p className={`${pill} bg-acid text-basement`}>Waived for {venue}</p>
              <div className="mt-3 flex flex-wrap items-end gap-x-5 gap-y-2">
                <p className="text-3xl font-bold text-bone-dim line-through decoration-gold decoration-[3px] sm:text-4xl">
                  {money(onboarding.price)}
                </p>
                <p className="text-5xl font-black leading-none text-acid sm:text-6xl">$0</p>
              </div>
              <p className="mt-3 text-xl font-bold text-bone">
                {onboarding.name}: waived
              </p>
              <p className="mt-1 max-w-prose text-base leading-relaxed text-bone">
                {venue}&apos;s site is a {onboarding.name}, which other venues pay{" "}
                {onboarding.from ? "from " : ""}
                <strong>{money(onboarding.price)}</strong> for. As the founding venue, {venue} pays nothing for it.
              </p>
              <ul className="mt-3 grid gap-x-6 gap-y-1 text-sm text-bone sm:grid-cols-2">
                {onboarding.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <span aria-hidden="true" className="text-acid">✓</span>
                    {f}
                  </li>
                ))}
              </ul>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -right-3 top-6 rotate-12 rounded-md border-4 border-acid/70 px-3 py-1 text-2xl font-black uppercase tracking-widest text-acid/70 sm:right-6 sm:text-3xl"
              >
                Waived
              </span>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="text-lg font-bold text-bone">{onboarding.name}</p>
                <p className="text-sm text-bone-dim">
                  {onboarding.from ? "from " : ""}
                  {money(onboarding.price)} one-time
                </p>
                {membership?.onboardingStatus && (
                  <span className={`${pill} bg-acid/15 text-acid`}>{membership.onboardingStatus}</span>
                )}
              </div>
              <p className="mt-1 text-sm text-bone-dim">{onboarding.blurb}</p>
            </>
          )}

          <p className="mb-2 mt-5 text-sm font-semibold text-bone">All onboarding options</p>
          <p className="mb-3 text-sm text-bone-dim">
            One-time, when a venue joins. Annual Pro includes Quick Start, or takes $299 off a bigger one.
          </p>
          <ul className="grid gap-3 sm:grid-cols-3">
            {ONBOARDING.map((o) => {
              const mine = o.id === onboarding.id;
              return (
                <li key={o.id} className={`${tile} ${mine ? "border-acid/70" : ""}`}>
                  <p className="text-lg font-bold text-bone">{o.name}</p>
                  <p className="text-lg font-bold text-bone">
                    {o.from ? <span className="text-sm font-normal text-bone-dim">from </span> : null}
                    <span className={mine && (waived || foundingBuild) ? "text-bone-dim line-through decoration-gold" : ""}>{money(o.price)}</span>
                    {mine && waived ? <span className="ml-2 text-acid">$0</span> : null}
                    {mine && foundingBuild ? <span className="ml-2 text-acid">{money(buildPrice!)}</span> : null}
                  </p>
                  {mine && (
                    <p className="text-xs font-bold uppercase tracking-wide text-acid">
                      {waived ? `${venue}'s · waived` : foundingBuild ? `${venue}'s · founding price` : `${venue}'s`}
                    </p>
                  )}
                  <p className="mt-1 text-sm text-bone-dim">{o.blurb}</p>
                  <ul className="mt-2 space-y-1 text-sm text-bone">
                    {o.features.map((f) => (
                      <li key={f} className="flex gap-2">
                        <span aria-hidden="true" className="text-acid">✓</span>
                        {f}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <Panel title={`Season ${CURRENT_SEASON} so far`} hint="Counted from the site's own records.">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            { label: "Sign-ups", value: usage.signups.toLocaleString("en-US") },
            { label: "DJs drawn", value: usage.drawn.toLocaleString("en-US") },
            { label: "Fan votes", value: usage.votes.toLocaleString("en-US") },
            {
              label: "Emails this month",
              value: usage.emailsThisMonth.toLocaleString("en-US"),
              of: plan.emailsPerMonth,
              used: usage.emailsThisMonth,
            },
            { label: "Admins", value: String(usage.admins), of: plan.admins, used: usage.admins, note: "Your team. The Open Decks team isn't counted." },
          ].map((u) => (
            <li key={u.label} className={tile}>
              <p className="text-sm text-bone-dim">{u.label}</p>
              <p className="mt-0.5 text-2xl font-bold text-bone">
                {u.value}
                {u.of ? <span className="text-base font-normal text-bone-dim"> of {u.of.toLocaleString("en-US")}</span> : null}
              </p>
              {u.of ? (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-bone/10" aria-hidden="true">
                  <div
                    className={`h-full rounded-full ${(u.used ?? 0) > u.of ? "bg-gold" : "bg-acid"}`}
                    style={{ width: `${Math.min(100, Math.round(((u.used ?? 0) / u.of) * 100))}%` }}
                  />
                </div>
              ) : null}
              {"note" in u && u.note ? <p className="mt-1.5 text-xs text-bone-dim">{u.note}</p> : null}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="All plans" hint="Standard prices for every venue: two plans, plus Multi-venue for groups. Pro can be paid by the season, by the year or by the month.">
        <ul className="grid gap-3 lg:grid-cols-3">
          {MAIN_PLANS.map((id) => planById(id)!).map((p) => (
            <li key={p.id} className={`${tile} ${p.id === plan.id ? "border-haze/60" : ""}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-lg font-bold text-bone">{p.name}</p>
                <p className="text-lg font-bold text-bone">
                  {p.price === null ? "Let's talk" : p.id === "pro" ? <span className="text-sm font-normal text-bone-dim">3 ways to pay</span> : money(p.price)}
                  {p.id !== "pro" && <span className="text-sm font-normal text-bone-dim">{perWord(p.per)}</span>}
                </p>
              </div>
              <p className="text-sm text-bone-dim">{p.blurb}</p>
              {p.id === plan.id && <p className="mt-1 text-xs font-bold uppercase tracking-wide text-haze">Your plan</p>}
              {p.id === "pro" && (
                <ul className="mt-3 grid grid-cols-3 gap-1.5" aria-label="Ways to pay for Pro">
                  {PAY_WAYS.map((w) => {
                    const wp = planById(w.id)!;
                    return (
                      <li key={w.id} className="rounded-lg border border-bone/10 bg-basement/60 px-2 py-2 text-center">
                        <p className="text-base font-bold leading-tight text-bone">{money(wp.price!)}</p>
                        <p className="text-xs text-bone-dim">{wp.per === "season" ? "a season" : wp.per === "year" ? "a year" : "a month"}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
              <ul className="mt-3 space-y-1 text-sm text-bone">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <span aria-hidden="true" className="text-acid">✓</span>
                    {f}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>

        <div className="mt-4 rounded-xl border border-bone/10 bg-basement/40 p-4">
          <p className="text-sm font-semibold text-bone">Ways to pay for Pro</p>
          <ul className="mt-3 grid gap-4 sm:grid-cols-3">
            {PAY_WAYS.map((w) => {
              const wp = planById(w.id)!;
              return (
                <li key={w.id}>
                  <p className="flex items-baseline justify-between gap-2 sm:justify-start">
                    <span className="text-sm font-semibold text-bone">{w.label}</span>
                    <span className="text-sm font-bold text-bone">
                      {money(wp.price!)}
                      <span className="font-normal text-bone-dim">{perWord(wp.per)}</span>
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-bone-dim">{w.note}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </Panel>
    </AdminPage>
  );
}
