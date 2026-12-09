/**
 * Open Decks plans and prices: the one place they live.
 *
 * Every price on the Membership & billing page comes from here, so changing
 * a price is a one-line edit. Pure, so it can be tested and shown anywhere.
 *
 * How venues pay:
 *   - Starter or Pro by the month, for venues that run all year.
 *   - A Season Pass for one season (up to 14 weeks), cheaper than three
 *     months of Pro, for venues that run in seasons. Between seasons the
 *     site stays up for free in off-season mode.
 *   - Annual Pro for venues that run three or more seasons a year: cheaper
 *     than three Season Passes, and it waives Quick Start onboarding.
 *   - A one-time onboarding fee, in three tiers, from the template as it is
 *     to a site built for their venue.
 */

export type PlanId = "starter" | "pro" | "season_pass" | "annual" | "multi";
export type OnboardingId = "quick_start" | "branded" | "custom";

export type Plan = {
  id: PlanId;
  name: string;
  /** Dollars; null for "talk to us". */
  price: number | null;
  per: "month" | "season" | "year" | null;
  blurb: string;
  features: string[];
  /** Emails a month and admins included; null for no set limit. */
  emailsPerMonth: number | null;
  admins: number | null;
};

export type Onboarding = {
  id: OnboardingId;
  name: string;
  price: number;
  /** "from" when it's quoted per venue. */
  from?: boolean;
  blurb: string;
  features: string[];
};

/** How long a Season Pass covers. */
export const SEASON_PASS_WEEKS = 14;

const PRO_FEATURES = [
  "Everything in Starter",
  "Vote-fraud protection and flagged accounts",
  "Photo editor with your own watermark",
  "Social post studio",
  "AI email writer",
  "Admin to-do list and daily email",
  "Up to 10,000 emails a month",
  "5 admins",
  "Your own domain",
  "Support: if something breaks, we fix it",
];

export const PLANS: Plan[] = [
  {
    id: "starter",
    name: "Starter",
    price: 49,
    per: "month",
    blurb: "Run open decks nights with the basics.",
    features: [
      "Sign-ups and DJ agreements",
      "Check-in and the draw",
      "Line-up and DJ pages",
      "Fan voting",
      "Automatic emails, up to 2,000 a month",
      "1 admin",
      "“Powered by Open Decks” on your site",
    ],
    emailsPerMonth: 2000,
    admins: 1,
  },
  {
    id: "pro",
    name: "Pro",
    price: 149,
    per: "month",
    blurb: "The full competition.",
    features: PRO_FEATURES,
    emailsPerMonth: 10000,
    admins: 5,
  },
  {
    id: "season_pass",
    name: "Season Pass",
    price: 349,
    per: "season",
    blurb: `Pro for one season, up to ${SEASON_PASS_WEEKS} weeks. Your site stays up free between seasons.`,
    features: [
      "Everything in Pro",
      `One season, up to ${SEASON_PASS_WEEKS} weeks (about 3 months, plus time for sign-ups)`,
      "Free off-season mode: past seasons, results and photos stay live, and people can join the list for next season",
    ],
    emailsPerMonth: 10000,
    admins: 5,
  },
  {
    id: "annual",
    name: "Annual Pro",
    price: 990,
    per: "year",
    blurb: "Pro all year, as many seasons as you like.",
    features: ["Everything in Pro", "Unlimited seasons", "Quick Start onboarding included, or $299 off a bigger one"],
    emailsPerMonth: 10000,
    admins: 5,
  },
  {
    id: "multi",
    name: "Multi-venue",
    price: null,
    per: null,
    blurb: "For groups and promoters running more than one room.",
    features: ["Everything in Pro, for every venue", "One login across venues", "Priced to fit"],
    emailsPerMonth: null,
    admins: null,
  },
];

export const ONBOARDING: Onboarding[] = [
  {
    id: "quick_start",
    name: "Quick Start",
    price: 299,
    blurb: "The template as it is, set up for you.",
    features: [
      "Your logo, colors, venue name and address",
      "Your logo as the photo watermark",
      "Your first season's calendar",
      "A 30-minute walkthrough",
    ],
  },
  {
    id: "branded",
    name: "Branded",
    price: 1250,
    blurb: "The template, made yours.",
    features: [
      "Everything in Quick Start",
      "Your own color scheme and fonts",
      "Branded email header",
      "Social post templates in your look",
      "Your own wording, rules and FAQ",
      "Your domain connected",
      "Two rounds of changes",
    ],
  },
  {
    id: "custom",
    name: "Custom Build",
    price: 3500,
    from: true,
    blurb: "Built for your venue.",
    features: [
      "Everything in Branded",
      "Custom design and layout",
      "Your own season format and rules",
      "Custom features",
      "Past seasons brought over",
      "Launch support on your first night",
    ],
  },
];

/**
 * Season Pass and Annual Pro are Pro, paid another way, not separate plans.
 * The page shows the plans (Starter, Pro, Multi-venue) and, inside Pro, the
 * three ways to pay for it.
 */
export const MAIN_PLANS: PlanId[] = ["starter", "pro", "multi"];

export const PAY_WAYS: { id: PlanId; label: string; note: string }[] = [
  { id: "season_pass", label: "By the season", note: `One season, up to ${SEASON_PASS_WEEKS} weeks. Your site stays up free between seasons. Best for 3-month seasons.` },
  { id: "annual", label: "By the year", note: "As many seasons as you like, and Quick Start onboarding included. Best for 3+ seasons a year." },
  { id: "pro", label: "By the month", note: "Cancel any time. Best if you run all year." },
];

export const payWayLabel = (id: string): string => PAY_WAYS.find((w) => w.id === id)?.label ?? planById(id)?.name ?? id;

export const planById = (id: string | null | undefined): Plan | null => PLANS.find((p) => p.id === id) ?? null;
export const onboardingById = (id: string | null | undefined): Onboarding | null => ONBOARDING.find((o) => o.id === id) ?? null;

/** A price with a percentage off, to the cent. */
export function discounted(price: number, pct: number): number {
  return Math.round(price * (1 - Math.min(100, Math.max(0, pct)) / 100) * 100) / 100;
}

/** "$149", "$174.50". */
export function money(dollars: number): string {
  return Number.isInteger(dollars) ? `$${dollars.toLocaleString("en-US")}` : `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "/mo", "/season", "/yr". */
export function perWord(per: Plan["per"]): string {
  return per === "month" ? "/mo" : per === "season" ? "/season" : per === "year" ? "/yr" : "";
}

/** How much a Season Pass saves against paying Pro monthly for a 3-month season, as a fraction. */
export function seasonPassSaving(): number {
  const pro = planById("pro")!.price!;
  return 1 - planById("season_pass")!.price! / (pro * 3);
}

/** The ways a member can pay once any free period ends, at their discount. */
export function payOptions(discountPct: number): { plan: Plan; price: number; full: number }[] {
  return (["season_pass", "annual", "pro"] as const).map((id) => {
    const plan = planById(id)!;
    return { plan, price: discounted(plan.price!, discountPct), full: plan.price! };
  });
}

/**
 * A founding venue's quote for its first season: its build at a founding
 * price and the Season Pass, each against an honest standard (the build's
 * list price; three months of Pro for the season), with the total saved.
 * Null without a founding build price. Pure, so the banner and the billing
 * page always show the same numbers.
 */
export type FoundingQuote = {
  rows: { key: string; name: string; what: string; standard: number; standardNote: string; price: number; pctOff: number }[];
  standardTotal: number;
  total: number;
  savings: number;
};

export function foundingQuote(onboarding: Onboarding | null, buildPrice: number | null, season: number): FoundingQuote | null {
  if (!onboarding || buildPrice === null || !Number.isFinite(buildPrice) || buildPrice < 0) return null;
  const pro = planById("pro")!.price!;
  const pass = planById("season_pass")!.price!;
  const pct = (std: number, price: number) => Math.round((1 - price / std) * 100);
  const rows = [
    {
      key: "build",
      name: onboarding.name,
      what: onboarding.blurb,
      standard: onboarding.price,
      standardNote: onboarding.from ? `from ${money(onboarding.price)}` : money(onboarding.price),
      price: buildPrice,
      pctOff: pct(onboarding.price, buildPrice),
    },
    {
      key: "pass",
      name: `Season ${season} Season Pass`,
      what: "Everything in Pro for the whole season",
      standard: pro * 3,
      standardNote: `${money(pro * 3)} (3 months of Pro)`,
      price: pass,
      pctOff: pct(pro * 3, pass),
    },
  ];
  const standardTotal = rows.reduce((t, r) => t + r.standard, 0);
  const total = rows.reduce((t, r) => t + r.price, 0);
  return { rows, standardTotal, total, savings: standardTotal - total };
}
