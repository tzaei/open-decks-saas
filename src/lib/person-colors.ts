import { assignColors, type ColorMap } from "./staff-display.ts";
import type { createSupabaseAdminClient } from "./supabase/server";

/** site_copy key holding each person's colour (email → colour name), forever. */
export const PERSON_COLORS_KEY = "admin.person_colors";

/**
 * Each person's saved colour, giving anyone new a random free one and saving
 * it, so nobody's colour ever changes. A failed read or save just shows the
 * colours worked out this time.
 */
export async function loadPersonColors(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  who: (string | null | undefined)[],
): Promise<ColorMap> {
  let saved: ColorMap = {};
  try {
    const { data } = await supabase.from("site_copy").select("value").eq("key", PERSON_COLORS_KEY).maybeSingle();
    const parsed: unknown = data?.value ? JSON.parse(data.value as string) : {};
    if (parsed && typeof parsed === "object") saved = parsed as ColorMap;
  } catch {
    saved = {};
  }
  const { colors, added } = assignColors(saved, who);
  if (added) {
    await Promise.resolve(
      supabase.from("site_copy").upsert({ key: PERSON_COLORS_KEY, value: JSON.stringify(colors) }, { onConflict: "venue_id,key" }),
    ).catch(() => null);
  }
  return colors;
}
