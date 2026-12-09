import { redirect } from "next/navigation";

import type { PhotoEdit } from "@/lib/photo-frame";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { seasonStart } from "@/lib/audiences";
import { photoSeason } from "@/lib/seasons";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { AdminPage, Panel, Pill } from "../Chrome";
import { ownerOnly } from "../OwnerOnly";
import { SeasonSwitch, pickSeason } from "../SeasonSwitch";
import { PhotoCard } from "./PhotoCard";
import { UploadPhotos } from "./UploadPhotos";

export const dynamic = "force-dynamic";
export const metadata = { title: "Photos", robots: { index: false } };

/**
 * The photographs, before anyone knows whose they are.
 *
 * A night produces a camera roll, not a set of named files, and the person who
 * can tell one competitor from another is a manager who was in the room. So
 * the pictures are uploaded first and named second: they sit here, watermarked
 * and viewable, until somebody assigns each one.
 *
 * Assigning is the only step that touches a competitor's page. Until then a
 * photograph is visible to staff and to nobody else.
 */
export default async function AdminPhotosPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  const blocked = await ownerOnly("/admin/photos", "Photos");
  if (blocked) return blocked;

  const season = pickSeason(await searchParams);
  const supabase = createSupabaseAdminClient();

  const [{ data: poolRows, error }, { data: djRows }, since] = await Promise.all([
    supabase
      .from("press_photo_pool")
      .select("id, source_name, assigned_dj_id, uploaded_at, original_ref, edit")
      .order("source_name"),
    // Every DJ, with their season: a pool photograph belongs to the season of
    // the DJ it is assigned to, whatever that DJ's status is now.
    supabase
      .from("djs")
      .select("id, stage_name, press_photo_url, status, season")
      .order("stage_name"),
    seasonStart(),
  ]);

  const djById = new Map(
    (djRows ?? []).map((d) => [
      d.id as string,
      {
        id: d.id as string,
        stage_name: d.stage_name as string,
        hasPhoto: Boolean(d.press_photo_url),
        status: d.status as string,
        season: (d.season as number | null) ?? 1,
      },
    ]),
  );

  /*
   * Which season a photograph is from. Assigned: the season of its DJ
   * (djs.season). Unassigned: press_photo_pool has no season column and no
   * link yet, so it is the season it was uploaded in, cut at the first entry
   * of this season (seasonStart). A Season 1 camera roll left unassigned
   * stays with Season 1 instead of turning up among this season's faces.
   */
  const seasonOfPhoto = (p: { assigned_dj_id: unknown; uploaded_at: unknown }) =>
    photoSeason(
      {
        assignedDjSeason: p.assigned_dj_id ? djById.get(p.assigned_dj_id as string)?.season : null,
        uploadedAt: p.uploaded_at as string | null,
      },
      since,
      CURRENT_SEASON,
    );
  const counts: Record<number, number> = {};
  for (const p of poolRows ?? []) {
    const s = seasonOfPhoto(p);
    counts[s] = (counts[s] ?? 0) + 1;
  }

  const pool = (poolRows ?? [])
    .filter((p) => seasonOfPhoto(p) === season)
    .map((p) => ({
      id: p.id as string,
      sourceName: (p.source_name as string) ?? null,
      // Changes when the photo is turned, so the preview reloads.
      version: String(p.original_ref ?? "").slice(-24),
      edit: (p.edit as PhotoEdit | null) ?? null,
      assignedDjId: (p.assigned_dj_id as string) ?? null,
      assignedTo: p.assigned_dj_id ? (djById.get(p.assigned_dj_id as string)?.stage_name ?? null) : null,
    }));

  // Who a photograph can go to: this season's competitors still on the roster
  // (active or draft), plus anyone a photograph here is already assigned to,
  // so the picker always shows the name it is set to.
  const assignedIds = new Set(pool.map((p) => p.assignedDjId).filter(Boolean));
  const djs = [...djById.values()]
    .filter(
      (d) =>
        (d.season === season && (d.status === "active" || d.status === "draft")) ||
        assignedIds.has(d.id),
    )
    .map((d) => ({ id: d.id, stage_name: d.stage_name, hasPhoto: d.hasPhoto }));

  const unassigned = pool.filter((p) => !p.assignedDjId);
  const assigned = pool.filter((p) => p.assignedDjId);
  const withoutPhoto = [...djById.values()].filter(
    (d) => d.season === season && (d.status === "active" || d.status === "draft") && !d.hasPhoto,
  );
  const isCurrent = season === CURRENT_SEASON;

  return (
    <AdminPage
      title="Photos"
      intro={
        isCurrent
          ? "Tag who's in each photo. It goes on their page only once it's tagged."
          : `Season ${season}'s photographs, kept as the record.`
      }
    >
      <SeasonSwitch path="/admin/photos" season={season} counts={counts} noun="photos" />

      {error && (
        <Panel>
          <p className="text-base text-bone-dim">
            The photo list can&rsquo;t be read right now. Reload the page; if it
            still says this, ask whoever looks after the site.
          </p>
        </Panel>
      )}

      <section className="grid grid-cols-2 divide-x divide-bone/10 overflow-hidden rounded-xl border border-bone/12 bg-panel">
        {[
          { n: unassigned.length, label: "Waiting to be tagged", tone: "text-haze" },
          { n: assigned.length, label: "Tagged", tone: "text-acid" },
        ].map((x) => (
          <div key={x.label} className="px-2 py-2.5 text-center">
            <p className={`text-xl font-bold leading-tight tabular-nums ${x.tone}`}>{x.n}</p>
            <p className="text-sm leading-tight text-bone-dim">{x.label}</p>
          </div>
        ))}
      </section>

      {/* Who still needs one, by name, so it can be acted on tonight. */}
      {isCurrent && withoutPhoto.length > 0 && (
        <p className="text-[0.9375rem] leading-snug text-bone">
          {withoutPhoto.length === 1
            ? `${withoutPhoto[0]!.stage_name} still needs a venue photo.`
            : `${withoutPhoto.length} DJs still need a venue photo: ${withoutPhoto.map((d) => d.stage_name).join(", ")}.`}
        </p>
      )}

      {/* New uploads are dated now, so they land in this season's photos.
          Offered on the current season only, where they will show up. */}
      {isCurrent && (
        <Panel
          title="Add photographs"
          hint="Tagging a DJ in a photo makes it their main picture; their own upload stays as the second. The watermark here is what the public sees."
        >
          <UploadPhotos />
        </Panel>
      )}

      {unassigned.length > 0 && (
        <Panel title="Waiting to be tagged" aside={<Pill tone="haze">{unassigned.length}</Pill>}>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {unassigned.map((photo) => (
              <PhotoCard key={photo.id} photo={photo} djs={djs} readOnly={!isCurrent} />
            ))}
          </ul>
        </Panel>
      )}

      {assigned.length > 0 && (
        <Panel
          title="Tagged"
          aside={<Pill tone="acid">{assigned.length}</Pill>}
          hint={isCurrent ? "Live on their page. Pick someone else to move it, or \u201cNobody yet\u201d to take it down." : undefined}
        >
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {assigned.map((photo) => (
              <PhotoCard key={photo.id} photo={photo} djs={djs} readOnly={!isCurrent} />
            ))}
          </ul>
        </Panel>
      )}

      {pool.length === 0 && !error && (
        <Panel>
          <p className="text-[0.9375rem] text-bone-dim">
            {isCurrent
              ? "No Season " + season + " photos yet. Add a night\u2019s pictures above and they appear here, ready to be tagged."
              : `No Season ${season} photos.`}
          </p>
        </Panel>
      )}
    </AdminPage>
  );
}
