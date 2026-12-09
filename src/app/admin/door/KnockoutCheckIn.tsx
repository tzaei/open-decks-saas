"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import type { DoorBattle } from "@/lib/door-tickets";
import { alphabetical, letterOf, matchesSearch } from "@/lib/door-list";
import type { CheckInResult } from "@/lib/knockout-checkin";

import { SearchBox } from "./KnockoutDoorSheet";

/** Tells Change the battles (on the same page) which DJ to open with. */
export const CHANGE_DJ_EVENT = "od:change-dj";

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" });

/**
 * Knockout DJ check-in: tonight's DJs A to Z with a "Find a DJ" box, and a
 * big "Check in" button per DJ. Tapped by mistake? "Undo". Several people (staff and door devices) see
 * each other's taps: the list comes back from the server every few seconds.
 */
export function KnockoutCheckIn({
  eventId,
  battles,
  arrivals,
  save,
  changeable = false,
}: {
  eventId: string;
  /** Admin only: a "Change…" button per DJ that opens Change the battles with them picked. */
  changeable?: boolean;
  battles: DoorBattle[];
  /** DJ id → when they were checked in. */
  arrivals: Record<string, string>;
  save: (form: FormData) => Promise<CheckInResult>;
}) {
  const router = useRouter();
  // Taps on their way: DJ id → here or not. The server's list wins once they land.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");

  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 8000);
    return () => window.clearInterval(t);
  }, [router]);

  const isHere = (id: string) => (id in pending ? pending[id] : Boolean(arrivals[id]));
  const djs = battles.flatMap((b) => b.djs);
  const hereCount = djs.filter((d) => isHere(d.id)).length;

  async function tap(djId: string, here: boolean) {
    setPending((p) => ({ ...p, [djId]: here }));
    setErrors((e) => {
      const next = { ...e };
      delete next[djId];
      return next;
    });
    const fd = new FormData();
    fd.set("event_id", eventId);
    fd.set("dj_id", djId);
    fd.set("here", here ? "1" : "0");
    let r: CheckInResult;
    try {
      r = await save(fd);
    } catch {
      r = { ok: false, djId, message: "No answer (weak signal?). Wait a few seconds and check again before tapping." };
    }
    if (!r.ok) setErrors((e) => ({ ...e, [djId]: r.message }));
    router.refresh();
    // Keep showing the tap until the fresh list has had a moment to arrive.
    window.setTimeout(() => {
      setPending((p) => {
        const next = { ...p };
        delete next[djId];
        return next;
      });
    }, r.ok ? 1500 : 0);
  }

  const list = alphabetical(battles);
  const shownList = list.filter((d) => matchesSearch(d.name, query));

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-bone/15 px-4 py-3">
        <p className="text-lg font-bold text-bone">
          <span className={hereCount === djs.length ? "text-acid" : ""}>{hereCount}</span> of {djs.length} DJs here
        </p>
        {hereCount < djs.length && (
          <p className="text-sm text-bone-dim">
            Not in yet:{" "}
            {list
              .filter((d) => !isHere(d.id))
              .map((d) => d.name)
              .join(", ")}
          </p>
        )}
      </div>

      <SearchBox value={query} onChange={setQuery} count={shownList.length} total={list.length} />

      {shownList.length === 0 ? (
        <p className="rounded-xl border border-bone/15 px-4 py-5 text-center text-lg text-bone-dim">
          No DJ tonight matches &ldquo;{query}&rdquo;.
        </p>
      ) : (
        <ul className="flex flex-col">
          {shownList.map((d, i) => {
            const letter = letterOf(d.name);
            const first = i === 0 || letterOf(shownList[i - 1]!.name) !== letter;
            const here = isHere(d.id);
            const at = arrivals[d.id];
            return (
              <li key={d.id} className="flex flex-col">
                {first && !query && (
                  <p aria-hidden="true" className="mt-3 border-b border-bone/15 pb-1 font-mono text-sm font-bold text-haze">
                    {letter}
                  </p>
                )}
                <div className={`border-b border-bone/10 py-2 ${here ? "bg-acid/[0.05]" : ""}`}>
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[1.25rem] font-bold leading-tight text-bone">{d.name}</p>
                      <p className={`truncate text-sm ${here ? "text-acid" : "text-bone-dim"}`}>
                        {here ? `✓ Here${at ? ` since ${time(at)}` : ""} · ` : ""}Battle {d.battle} · vs {d.vs}
                      </p>
                    </div>
                    {here ? (
                      <button
                        type="button"
                        onClick={() => tap(d.id, false)}
                        aria-label={`Undo: ${d.name} isn't here`}
                        className="min-h-14 w-28 shrink-0 rounded-xl border border-gold/50 text-base font-semibold text-gold"
                      >
                        Undo
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => tap(d.id, true)}
                        aria-label={`Check in ${d.name}`}
                        className="min-h-14 w-28 shrink-0 rounded-xl bg-acid text-lg font-bold text-basement active:scale-[0.96]"
                      >
                        Check in
                      </button>
                    )}
                  </div>
                  {changeable && (
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent(CHANGE_DJ_EVENT, { detail: d.id }))}
                      aria-label={`Change ${d.name}: didn't show up, swap or move`}
                      className="mt-1 min-h-11 text-left text-[0.9375rem] font-semibold text-haze underline underline-offset-2"
                    >
                      Not here? Swap, move or replace…
                    </button>
                  )}
                  {errors[d.id] && (
                    <p role="alert" className="mt-2 rounded-lg border border-gold/50 bg-gold/[0.1] px-3 py-2 text-[0.9375rem] text-gold">
                      Not saved. {errors[d.id]}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
