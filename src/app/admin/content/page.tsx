import { redirect } from "next/navigation";

import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import Link from "next/link";

import { COPY_FIELDS, CONTENT_CURRENT_GROUPS, isCurrentContentGroup, isEmailGroup } from "@/lib/copy";
import { ownerOnly } from "../OwnerOnly";
import { AdminPage, Panel } from "../Chrome";
import { ContentForm } from "./ContentForm";
import { SectionRail } from "./SectionRail";

export const dynamic = "force-dynamic";
export const metadata = { title: "Content", robots: { index: false } };

/**
 * Edit every word on the front page.
 *
 * Text only — there is no way to change color, size, or layout from here, by
 * design. The wording is the part that changes weekly; the design is the part
 * that shouldn't.
 */
/** Where each section actually shows up, so the label is not the only clue. */
/** Section names in plain words, for the buttons. The URL keeps the stored name. */
const SECTION_LABEL: Record<string, string> = {
  "Season 2": "Season 2 pages",
  Hero: "Top of the page",
  Voting: "The board",
  "Season change": "End-of-season notice",
  Footer: "Bottom of the page",
};

/** Field labels in plain words, where the stored one is a designer's word. */
const plainLabel = (label: string) => label.replace(/, eyebrow$/, ", small line above the heading");

const WHERE: Record<string, string> = {
  "Season 2": "The front page, the /rules page and sign-ups, this season",
  Sponsors: "The sponsor strip on the front page",
  Hero: "Season 1 archive (/season-one): the top of the page",
  Voting: "Season 1 archive (/season-one): the board and its rules",
  "How it works": "Season 1 archive (/season-one): the cards under the board",
  "Season change": "Season 1 archive (/season-one): the end-of-season notice",
  Schedule: "Season 1 archive (/season-one): the calendar heading and links",
  Rules: "Season 1 archive: the /season-one/rules page",
  Footer: "Season 1 archive (not shown on this season's pages)",
};

export default async function ContentPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  const blocked = await ownerOnly("/admin/content", "Content");
  if (blocked) return blocked;

  const supabase = createSupabaseAdminClient();
  const { data } = await supabase.from("site_copy").select("key, value");
  const overrides = new Map((data ?? []).map((r) => [r.key as string, r.value as string]));

  // Emails are edited on the Email tab, next to the log of what they sent;
  // settings stored as copy (the next draw's voting window) on their own page.
  const fields = COPY_FIELDS.filter((f) => !isEmailGroup(f.group) && !f.editedOn);
  const all = [...new Set(fields.map((f) => f.group))];
  // This season's sections first, Season 2 opening by default; Season 1's
  // front page and rules after, folded under the archive.
  const current = CONTENT_CURRENT_GROUPS.filter((g) => all.includes(g));
  const archive = all.filter((g) => !isCurrentContentGroup(g));
  const groups = [...current, ...archive];

  // One section on screen at a time, chosen in the URL.
  const params = await searchParams;
  const asked = typeof params.section === "string" ? params.section : null;
  const active = asked && groups.includes(asked) ? asked : (groups[0] ?? "");

  const section = (name: string) => {
    const own = fields.filter((f) => f.group === name);
    return {
      name,
      label: SECTION_LABEL[name],
      total: own.length,
      edited: own.filter((f) => overrides.has(f.key)).length,
    };
  };
  const shown = fields.filter((f) => f.group === active);
  const movedHere = COPY_FIELDS.filter((f) => f.editedOn && f.group === active);

  return (
    <AdminPage
      title="Content"
      intro="Edit a box, then press Save all changes. Empty a box and save to put back the original words."
    >
      <SectionRail
        sections={current.map(section)}
        archive={archive.map(section)}
        archiveLabel="Season 1 (archive)"
        active={active}
        hrefFor={(name) => `/admin/content?section=${encodeURIComponent(name)}`}
      />

      <ContentForm>
        <Panel title={SECTION_LABEL[active] ?? active}>
          {WHERE[active] && (
            <p className="-mt-1 mb-3 text-sm leading-snug text-bone-dim">{WHERE[active]}</p>
          )}
          {movedHere.some((f) => f.editedOn === "/admin/voting") && (
            <p className="mb-3 rounded-lg border border-bone/15 px-3 py-2 text-sm leading-snug text-bone-dim">
              The voting window for the next draw is set on the{" "}
              <Link href="/admin/voting" className="text-haze underline underline-offset-2">
                Voting page
              </Link>
              , with every other voting time this season.
            </p>
          )}
          {movedHere.some((f) => f.editedOn === "/admin/signups") && (
            <p className="mb-3 rounded-lg border border-bone/15 px-3 py-2 text-sm leading-snug text-bone-dim">
              Opening and closing entries is the button on{" "}
              <Link href="/admin/signups" className="text-haze underline underline-offset-2">
                Check-in &amp; draw
              </Link>
              .
            </p>
          )}

          <div className="flex flex-col gap-3.5">
            {shown.map((field) => {
              const current = overrides.get(field.key) ?? field.value;
              const edited = overrides.has(field.key);
              return (
                <label key={field.key} className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-bone">{plainLabel(field.label)}</span>
                    {edited && (
                      <span className="rounded-full bg-haze/15 px-2 py-0 text-sm font-medium leading-6 text-haze">
                        changed from the original
                      </span>
                    )}
                  </span>

                  {field.multiline ? (
                    <textarea
                      name={`copy:${field.key}`}
                      defaultValue={current}
                      rows={3}
                      className="w-full scroll-mb-28 rounded-lg border border-bone/15 bg-basement px-3 py-2 text-base leading-snug text-bone outline-none focus:border-haze"
                    />
                  ) : (
                    <input
                      type="text"
                      name={`copy:${field.key}`}
                      defaultValue={current}
                      className="w-full min-h-11 scroll-mb-28 rounded-lg border border-bone/15 bg-basement px-3 py-2 text-base text-bone outline-none focus:border-haze"
                    />
                  )}

                  {field.hint && (
                    <span className="text-sm leading-snug text-bone-dim">
                      {field.hint}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </Panel>
      </ContentForm>
    </AdminPage>
  );
}
