import { knockoutChanges, sendsAt } from "@/lib/s2-challenger-mail";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

import { ActButton } from "./ActButton";
import { publishChanges } from "./knockout-changes-actions";
import { H2, HINT } from "./ui";

const time = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" });

/**
 * "Publish changes": battle changes are saved without emailing anyone. This
 * lists the DJs whose battle changed since their last email, and one button
 * makes it final: an hour later each of them gets one email saying where they
 * stand now. Then it shows the emails on their way.
 */
export async function PublishChangesBox() {
  let data: Awaited<ReturnType<typeof knockoutChanges>>;
  try {
    data = await knockoutChanges(createSupabaseAdminClient());
  } catch {
    return null;
  }
  if (!data.ready) return null;
  const told = data.pending.filter((c) => c.emailed);
  const list = told.map((c) => `• ${c.stageName}: ${c.what}`).join("\n");
  // The emails go at the first hourly check an hour after publishing.
  const goesAt = time(data.publishGoesAt);

  return (
    <section
      aria-labelledby="publish-changes-h"
      className={`flex flex-col gap-2 rounded-xl border-2 px-4 py-3 ${
        data.pending.length ? "border-gold/60 bg-gold/[0.06]" : "border-bone/12 bg-panel"
      }`}
    >
      <h2 id="publish-changes-h" className={H2}>
        Publish changes
      </h2>
      {data.pending.length === 0 ? (
        <p className={HINT}>Everything is published. Saved changes don&apos;t email anyone until you publish them.</p>
      ) : (
        <>
          <p className="text-[0.9375rem] leading-snug text-bone">
            {told.length ? (
              <>
                <strong>
                  {told.length === 1 ? "1 DJ hasn't" : `${told.length} DJs haven't`} been told about a change yet.
                </strong>{" "}
                Nobody is emailed until you tap Publish changes. Then, an hour later, each gets one email saying where
                they stand now.
              </>
            ) : (
              <>Some changes aren&apos;t published, but nobody needs an email about them.</>
            )}
          </p>
          {told.length > 0 && (
            <ul className="flex flex-col gap-1 text-[0.9375rem] leading-snug text-bone-dim">
              {told.map((c) => (
                <li key={c.djId}>
                  <span className="font-semibold text-bone">{c.stageName}</span>: {c.what}
                </li>
              ))}
            </ul>
          )}
          <ActButton
            action={publishChanges}
            fields={{}}
            label={told.length ? `Publish changes (${told.length} email${told.length === 1 ? "" : "s"})` : "Publish changes"}
            pendingLabel="Publishing…"
            tone="primary"
            big
            confirm={
              told.length
                ? `Publish these changes?\n\nIn about an hour (around ${goesAt}), ${told.length === 1 ? "this DJ gets" : `these ${told.length} DJs get`} an email telling them where they stand now:\n\n${list}\n\nSave any board changes first: only saved changes are published.`
                : "Publish these changes? Nobody gets an email."
            }
          />
        </>
      )}
      {data.going.length > 0 && (
        <p className="text-sm leading-snug text-bone-dim">
          <span className="font-semibold text-acid">Emails on their way:</span>{" "}
          {data.going.map((g) => `${g.stageName} (around ${time(sendsAt(g.at))})`).join(", ")}.
        </p>
      )}
    </section>
  );
}
