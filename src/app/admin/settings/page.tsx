import { redirect } from "next/navigation";

import { roleOf } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { InviteAdmin } from "../InviteAdmin";
import { SettingsForm } from "../SettingsForm";
import { AdminPage, Panel } from "../Chrome";
import { ownerOnly } from "../OwnerOnly";
import { MainAdminForm } from "./MainAdminForm";
import { ResetTwoStep } from "./ResetTwoStep";
import { getAdminUser } from "@/lib/admin";
import { MAIN_ADMIN_KEY, TODO_REMINDER_KEY } from "@/lib/admin-reminder";
import { isPlatformOwner } from "@/lib/membership";
import { twoStepOn } from "@/lib/two-step";
import { withVenueRoles } from "@/lib/venue-staff";
import { isHelper } from "@/lib/staff-display";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings", robots: { index: false } };

export default async function SettingsPage() {
  if (!isSupabaseConfigured()) redirect("/admin");
  // Settings rewrite the competition itself — staff run nights, they don't retune the season.
  const blocked = await ownerOnly("/admin/settings", "Settings");
  if (blocked) return blocked;

  const me = await getAdminUser();
  const iAmTeam = isPlatformOwner(me);
  const supabase = createSupabaseAdminClient();
  const [{ data: settings }, users, { data: adminCopy }] = await Promise.all([
    supabase.from("settings").select("*").single(),
    // Who can sign in to this admin. A failed read just hides the list.
    supabase.auth.admin.listUsers({ perPage: 1000 }).catch(() => null),
    supabase.from("site_copy").select("key, value").in("key", [MAIN_ADMIN_KEY, TODO_REMINDER_KEY]),
  ]);
  const copyOf = (k: string) => ((adminCopy ?? []).find((r) => r.key === k)?.value as string | null) ?? "";
  const staffUsers = (await withVenueRoles(supabase, users?.data?.users ?? [])).filter((u) => {
    const role = roleOf(u);
    return role === "admin" || role === "superadmin";
  });
  const twoStep = await twoStepOn(supabase, staffUsers);
  const staff = staffUsers
    .map((u) => ({
      email: u.email ?? "(no email)",
      role: roleOf(u),
      team: isPlatformOwner(u),
      lastIn: u.last_sign_in_at ?? null,
      twoStep: twoStep.has(u.id),
      me: u.id === me?.id,
    }))
    .filter((u) => u.role === "admin" || u.role === "superadmin")
    .sort((a, b) => (a.role === b.role ? a.email.localeCompare(b.email) : a.role === "superadmin" ? -1 : 1));

  return (
    <AdminPage
      title="Settings"
      intro="Changes are live on the site as soon as you save."
    >
      {settings ? (
        <Panel title="Competition">
          <SettingsForm settings={settings} />
        </Panel>
      ) : (
        <Panel title="Competition">
          <p className="text-sm leading-relaxed text-gold">
            No settings row found. Run the seed SQL to create the initial settings.
          </p>
        </Panel>
      )}

      <Panel title="Main admin" hint="Who gets an email when something on Home's to-do list needs doing.">
        <MainAdminForm email={copyOf(MAIN_ADMIN_KEY)} on={copyOf(TODO_REMINDER_KEY).trim().toLowerCase() !== "off"} />
      </Panel>

      <Panel title="Staff" hint="Everyone who can sign in here. There's no public sign-up.">
        {staff.length > 0 && (
          <ul className="mb-4 divide-y divide-bone/10 rounded-lg border border-bone/10">
            {staff.map((u) => (
              <li key={u.email} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5">
                <span className="min-w-0 break-all text-sm text-bone">{isHelper(u.email) ? "Assistant" : u.email}</span>
                <span className="text-sm text-bone-dim">
                  {u.team ? "Open Decks team" : u.role === "superadmin" ? "Owner" : "Staff"}
                  {u.lastIn
                    ? ` · last in ${new Date(u.lastIn).toLocaleDateString("en-US", { timeZone: "America/Denver", month: "short", day: "numeric" })}`
                    : " · never signed in"}
                  {u.twoStep ? " · 2FA on" : " · 2FA not set up yet"}
                </span>
                {iAmTeam && !u.me && u.twoStep && <ResetTwoStep email={u.email} />}
              </li>
            ))}
          </ul>
        )}
        <InviteAdmin />
      </Panel>
    </AdminPage>
  );
}
