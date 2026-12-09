// Puts the stand-in portraits into Storage and points each DJ at theirs.
// Re-runnable: uploading again just replaces the file and the URL.
import { readdir, readFile } from "node:fs/promises";
import { join, parse } from "node:path";
import { uploadDjPhoto } from "../src/lib/storage.ts";
import { createSupabaseAdminClient } from "../src/lib/supabase/server.ts";

const dir = process.env.PIX!;
const supabase = createSupabaseAdminClient();
const { data: djs } = await supabase.from("djs").select("id, slug, stage_name");
const bySlug = new Map((djs ?? []).map((d) => [d.slug, d]));

for (const name of (await readdir(dir)).filter((f) => f.endsWith(".jpg"))) {
  const slug = parse(name).name;
  const dj = bySlug.get(slug);
  if (!dj) { console.log("skip (no DJ):", slug); continue; }
  const buf = await readFile(join(dir, name));
  const url = await uploadDjPhoto(new File([new Uint8Array(buf)], name, { type: "image/jpeg" }), slug);
  const { error } = await supabase.from("djs").update({ photo_url: url }).eq("id", dj.id);
  console.log(error ? `FAILED ${slug}: ${error.message}` : `${dj.stage_name} -> ${url!.split("/").pop()}`);
}
