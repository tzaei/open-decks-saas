import Link from "next/link";
import { redirect } from "next/navigation";

import { getAdminUser, roleOf } from "@/lib/admin";

/**
 * The one page a manager (a plain admin) sees on a page only the owner
 * account can use: Settings, Inbox, Photos, Flagged, Email and the rest.
 * Plain words and a way back to Home, instead of a silent bounce to Home
 * that looks like the button didn't work. Shows no data from the page.
 */
export function OwnerOnly({ area }: { area: string }) {
  return (
    <main id="main" className="mx-auto w-full max-w-xl flex-1 px-5 py-10">
      <div className="rounded-xl border border-bone/15 bg-panel p-5">
        <p className="text-sm text-gold font-medium">{area}</p>
        <h1 className="mt-2 font-display text-2xl font-extrabold leading-tight text-bone">Owner account only</h1>
        <p className="mt-3 text-base leading-relaxed text-bone">
          This page is for the owner account. Ask Jamie or Chris if you need something changed here.
        </p>
        <Link
          href="/admin"
          className="mt-5 inline-flex min-h-12 items-center justify-center rounded-full bg-haze px-6 text-sm font-semibold text-basement transition-opacity hover:opacity-90"
        >
          ← Back to Home
        </Link>
      </div>
    </main>
  );
}

/**
 * The guard for an owner-only page. Signed out: off to sign in, then back to
 * `path`. A manager: the OwnerOnly page to return. The owner: null, so the
 * page carries on.
 *
 *   const blocked = await ownerOnly("/admin/settings", "Settings");
 *   if (blocked) return blocked;
 */
export async function ownerOnly(
  path: string,
  area: string,
  options: { evenIfLocked?: boolean } = {},
): Promise<React.ReactElement | null> {
  // evenIfLocked: a page a locked account may still open (Membership &
  // billing). Without it a locked account would be sent to sign in, which
  // sends it straight back here.
  const user = await getAdminUser(options);
  if (!user) redirect(`/admin/sign-in?next=${encodeURIComponent(path)}`);
  return roleOf(user) === "superadmin" ? null : <OwnerOnly area={area} />;
}
