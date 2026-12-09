import { redirect } from "next/navigation";

import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { PostStudio } from "./PostStudio";
import { ownerOnly } from "../OwnerOnly";
import { AdminPage } from "../Chrome";

export const dynamic = "force-dynamic";
export const metadata = { title: "Social posts", robots: { index: false } };

export default async function PostsPage() {
  if (!isSupabaseConfigured()) redirect("/admin");
  const blocked = await ownerOnly("/admin/posts", "Social posts");
  if (blocked) return blocked;

  // This season's competitors only. Season 1's posters still render from
  // their own profiles, but the studio makes this season's posts.
  const { data: djs } = await createSupabaseAdminClient()
    .from("djs")
    .select("id, stage_name")
    .eq("season", CURRENT_SEASON)
    .eq("status", "active")
    .order("stage_name");

  return (
    <AdminPage
      title="Social posts"
      intro="Season 2 graphics in the neon look of the site: the sign, the pink frame, the lit names. Nothing on them dates, so any post works on any day. Pick one, download, post."
    >
      <PostStudio
        season={CURRENT_SEASON}
        djs={(djs ?? []).map((d) => ({ id: d.id, label: d.stage_name }))}
      />
    </AdminPage>
  );
}
