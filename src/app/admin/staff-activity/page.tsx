import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { getAdminUser, roleOf } from "@/lib/admin";
import { PAGE_VIEW } from "@/lib/audit";
import { isSupabaseConfigured } from "@/lib/data";
import { isPlatformOwner } from "@/lib/membership";
import { twoStepOn } from "@/lib/two-step";
import { requestNow } from "@/lib/request-now";
import {
  RANGES,
  dayHeading,
  denverClock,
  denverDay,
  describeActivity,
  deviceName,
  groupByDay,
  nightKindAt,
  pickRange,
  type NightAt,
  type RangeKey,
} from "@/lib/staff-activity";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { AdminPage, EmptyState, Panel, Pill } from "../Chrome";
import { BTN_QUIET, HINT, ROWS } from "../ui";
import { withVenueRoles } from "@/lib/venue-staff";
import { isHelper, scrubHelper, staffName } from "@/lib/staff-display";

export const dynamic = "force-dynamic";

/**
 * Staff activity: who went where, and when. For the platform owner account
 * only. Anyone else (every other admin and superadmin included) gets the
 * same plain 404 as a page that doesn't exist, so the page gives nothing away.
 */
async function owner() {
  if (!isSupabaseConfigured()) return null;
  const me = await getAdminUser();
  return me && isPlatformOwner(me) ? me : null;
}

export async function generateMetadata(): Promise<Metadata> {
  return (await owner()) ? { title: "Staff activity", robots: { index: false } } : { robots: { index: false } };
}

/** Most rows a timeline shows at once. */
const CAP = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Person = {
  id: string;
  name: string;
  email: string;
  role: string;
  twoStep: boolean;
  /** From the auth record, in case the log has no sign-in for them. */
  authLastIn: string | null;
};

type Row = {
  id: string;
  action: string;
  detail: Record<string, unknown> | null;
  device: string | null;
  user_agent: string | null;
  created_at: string;
};

const nameOf = (u: { email?: string | null; user_metadata?: unknown }) => {
  if (isHelper(u.email)) return staffName(u.email);
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  for (const key of ["name", "full_name", "display_name"]) {
    const v = meta[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return u.email ?? "(no email)";
};

/** "Today, 9:42 PM" / "Yesterday, 11:05 AM" / "Friday, Nov 27, 8:00 PM". */
const when = (iso: string, nowMs: number) => `${dayHeading(denverDay(iso), nowMs)}, ${denverClock(iso)}`;

export default async function StaffActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const me = await owner();
  if (!me) notFound();

  const params = await searchParams;
  const now = await requestNow();
  const supabase = createSupabaseAdminClient();

  // Every staff account but the owner's own.
  const { data: users } = await supabase.auth.admin.listUsers({ perPage: 1000 }).catch(() => ({ data: null }));
  const staffUsers = (await withVenueRoles(supabase, users?.users ?? [])).filter((u) => {
    const role = roleOf(u);
    return (role === "admin" || role === "superadmin") && !isPlatformOwner(u);
  });
  const twoStep = await twoStepOn(supabase, staffUsers);
  const staff: Person[] = staffUsers
    .map((u) => ({
      id: u.id,
      name: nameOf(u),
      // The helper login's address is never shown.
      email: isHelper(u.email) ? staffName(u.email) : (u.email ?? "(no email)"),
      role: roleOf(u),
      twoStep: twoStep.has(u.id),
      authLastIn: u.last_sign_in_at ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const who = typeof params.who === "string" && UUID.test(params.who) ? params.who : null;
  if (who) {
    const person = staff.find((p) => p.id === who);
    if (!person) {
      return (
        <AdminPage title="Staff activity">
          <Panel>
            <p className="text-[0.9375rem] text-bone">That person isn&rsquo;t on the staff list any more.</p>
            <Link href="/admin/staff-activity" className={`${BTN_QUIET} mt-2 -ml-2`}>
              ← All staff
            </Link>
          </Panel>
        </AdminPage>
      );
    }
    return <Timeline person={person} range={pickRange(params.range)} nowMs={now} />;
  }

  // Last sign-in and last page opened, per person. A handful of staff, so a
  // pair of one-row reads each is cheaper than reading the whole log.
  const latest = (id: string, action: string) =>
    supabase
      .from("admin_audit")
      .select("created_at, device, user_agent")
      .eq("actor_id", id)
      .eq("action", action)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(
        (r) => (r.data as { created_at: string; device: string | null; user_agent: string | null } | null) ?? null,
        () => null,
      );
  const seen = await Promise.all(
    staff.map(async (p) => {
      const [signIn, view] = await Promise.all([latest(p.id, "sign_in"), latest(p.id, PAGE_VIEW)]);
      return { signIn, view };
    }),
  );

  return (
    <AdminPage
      title="Staff activity"
      intro="Only your account can see this page. Tap a person to see when they signed in, every page they opened and everything they changed. Times are Denver."
    >
      <Panel padded={false} title="Staff" aside={<Pill>{staff.length}</Pill>}>
        {staff.length === 0 ? (
          <EmptyState>No other staff accounts yet.</EmptyState>
        ) : (
          <ul className={ROWS}>
            {staff.map((p, i) => {
              const { signIn, view } = seen[i]!;
              const lastIn = signIn?.created_at ?? p.authLastIn;
              const lastDevice = signIn ? deviceName(signIn.user_agent, signIn.device) : null;
              return (
                <li key={p.id}>
                  <Link
                    href={`/admin/staff-activity?who=${p.id}`}
                    className="flex min-h-20 items-center gap-3 px-4 py-3.5 transition-colors hover:bg-bone/[0.04] focus-visible:bg-bone/[0.06] focus-visible:outline-none sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-[1.0625rem] font-bold text-bone">{p.name}</span>
                        {p.twoStep ? <Pill tone="acid">2FA on</Pill> : <Pill tone="gold">2FA off</Pill>}
                      </p>
                      {p.name !== p.email && <p className={`break-all ${HINT}`}>{p.email}</p>}
                      <p className="mt-1 text-sm leading-snug text-bone">
                        <span className="text-bone-dim">Last signed in </span>
                        {lastIn ? `${when(lastIn, now)}${lastDevice ? ` on ${lastDevice}` : ""}` : "never"}
                      </p>
                      <p className="text-sm leading-snug text-bone">
                        <span className="text-bone-dim">Last seen </span>
                        {view ? when(view.created_at, now) : "not yet"}
                      </p>
                    </div>
                    <span aria-hidden="true" className="shrink-0 text-2xl leading-none text-bone-dim">
                      ›
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </AdminPage>
  );
}

/** One person's timeline: newest first, a section per Denver day. */
async function Timeline({ person, range, nowMs }: { person: Person; range: RangeKey; nowMs: number }) {
  const supabase = createSupabaseAdminClient();
  const sinceMs = nowMs - RANGES[range].hours * 3_600_000;
  const since = new Date(sinceMs).toISOString();

  const { data } = await supabase
    .from("admin_audit")
    .select("id, action, detail, device, user_agent, created_at")
    .eq("actor_id", person.id)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(CAP + 1);
  const all = (data ?? []) as Row[];
  const capped = all.length > CAP;
  const rows = all.slice(0, CAP);

  // Names for the ids the log lines carry.
  const djIds = new Set<string>();
  const battleIds = new Set<string>();
  for (const r of rows) {
    const d = r.detail ?? {};
    for (const key of ["dj_id", "winner", "added", "removed"]) {
      const v = d[key];
      if (typeof v === "string" && UUID.test(v)) djIds.add(v);
    }
    if (typeof d.battle_id === "string" && UUID.test(d.battle_id)) battleIds.add(d.battle_id);
  }
  const viewsTonight = rows.some(
    (r) => r.action === PAGE_VIEW && typeof r.detail?.path === "string" && /^\/admin\/(tonight|door)/.test(r.detail.path),
  );
  const [djs, battles, nights] = await Promise.all([
    djIds.size
      ? supabase.from("djs").select("id, stage_name").in("id", [...djIds]).then((r) => r.data ?? [], () => [])
      : [],
    battleIds.size
      ? supabase.from("challenger_battles").select("id, position").in("id", [...battleIds]).then((r) => r.data ?? [], () => [])
      : [],
    // What the menu called tonight's pages at the time ("Run the battles" on a Knockout night).
    viewsTonight
      ? supabase
          .from("events")
          .select("starts_at, kind")
          .neq("status", "cancelled")
          .eq("hidden", false)
          .gte("starts_at", new Date(sinceMs - 10 * 3_600_000).toISOString())
          .order("starts_at")
          .limit(500)
          .then((r) => r.data ?? [], () => [])
      : [],
  ]);
  const djName = new Map((djs as { id: string; stage_name: string }[]).map((d) => [d.id, d.stage_name]));
  const battleNo = new Map((battles as { id: string; position: number }[]).map((b) => [b.id, b.position]));
  const nightList: NightAt[] = (nights as { starts_at: string; kind: string | null }[]).map((n) => ({
    startsMs: Date.parse(n.starts_at),
    kind: n.kind,
  }));

  const counts = {
    signIns: rows.filter((r) => r.action === "sign_in").length,
    pages: rows.filter((r) => r.action === PAGE_VIEW).length,
    changes: rows.filter((r) => r.action !== "sign_in" && r.action !== PAGE_VIEW).length,
  };
  const days = groupByDay(rows);
  const href = (r: RangeKey) => `/admin/staff-activity?who=${person.id}${r === "7d" ? "" : `&range=${r}`}`;

  return (
    <AdminPage
      eyebrow="Staff activity"
      title={person.name}
      intro={`${person.name !== person.email ? `${person.email} · ` : ""}${person.role === "superadmin" ? "Owner login" : "Staff login"} · 2FA ${person.twoStep ? "on" : "off"}. Newest first, Denver time.`}
      action={
        <Link href="/admin/staff-activity" className={BTN_QUIET}>
          ← All staff
        </Link>
      }
    >
      <nav aria-label="How far back" className="flex flex-wrap gap-2">
        {(Object.keys(RANGES) as RangeKey[]).map((r) => {
          const on = r === range;
          return (
            <Link
              key={r}
              href={href(r)}
              aria-current={on ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-full border px-4 text-[0.9375rem] font-semibold transition-colors ${
                on ? "border-haze bg-haze/[0.16] text-haze" : "border-bone/20 text-bone-dim hover:text-bone"
              }`}
            >
              {RANGES[r].label}
            </Link>
          );
        })}
      </nav>

      <section className="grid grid-cols-3 gap-3">
        <Count label={counts.signIns === 1 ? "sign-in" : "sign-ins"} value={counts.signIns} />
        <Count label={counts.pages === 1 ? "page opened" : "pages opened"} value={counts.pages} />
        <Count label={counts.changes === 1 ? "change" : "changes"} value={counts.changes} />
      </section>

      {capped && (
        <p className={HINT}>
          Showing the latest {CAP}. Pick a shorter time to see everything in it.
        </p>
      )}

      {days.length === 0 ? (
        <Panel>
          <p className="text-[0.9375rem] text-bone-dim">Nothing from {person.name} in this time.</p>
        </Panel>
      ) : (
        days.map(({ day, rows: dayRows }) => (
          <Panel key={day} title={dayHeading(day, nowMs)} aside={<Pill>{dayRows.length}</Pill>} padded={false}>
            <ul className={ROWS}>
              {dayRows.map((r) => {
                const kind = r.action === "sign_in" ? "sign-in" : r.action === PAGE_VIEW ? "view" : "change";
                const text = describeActivity(r, {
                  dj: (id) => djName.get(id) ?? null,
                  battle: (id) => battleNo.get(id) ?? null,
                  nightKind: r.action === PAGE_VIEW ? nightKindAt(Date.parse(r.created_at), nightList) : null,
                });
                const device = deviceName(r.user_agent, r.device);
                return (
                  <li
                    key={r.id}
                    className={`flex min-h-12 items-baseline gap-3 px-4 py-2.5 sm:px-5 ${kind === "sign-in" ? "bg-gold/[0.07]" : ""}`}
                  >
                    <span className="w-[4.75rem] shrink-0 text-sm font-medium tabular-nums text-bone-dim">
                      {denverClock(r.created_at)}
                    </span>
                    <span
                      className={`min-w-0 flex-1 break-words text-[0.9375rem] leading-snug ${
                        kind === "view" ? "text-bone-dim" : "font-semibold text-bone"
                      }`}
                    >
                      {scrubHelper(text)}
                      {device && kind !== "sign-in" && (
                        <span className="block text-sm font-normal text-bone-dim sm:hidden">{device}</span>
                      )}
                    </span>
                    {device && kind !== "sign-in" && (
                      <span className="hidden shrink-0 text-sm text-bone-dim sm:inline">{device}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>
        ))
      )}
    </AdminPage>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-bone/12 bg-panel p-3 sm:p-4">
      <p className="font-display text-2xl font-extrabold leading-none text-bone sm:text-3xl">{value.toLocaleString()}</p>
      <p className="mt-1.5 text-sm font-medium text-bone-dim">{label}</p>
    </div>
  );
}
