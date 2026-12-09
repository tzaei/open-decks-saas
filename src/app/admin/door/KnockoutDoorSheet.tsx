"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { alphabetical, letterOf, matchesSearch } from "@/lib/door-list";
import { doorPoints } from "@/lib/s2-challengers";

import type { DoorBattle, TicketResult } from "@/lib/door-tickets";

import { addKnockoutTickets } from "./ticket-actions";

export type { DoorBattle };

type Flash = { ok: boolean; text: string; n: number };

const tix = (n: number) => `${n} ticket${n === 1 ? "" : "s"}`;

/**
 * The Knockout door sheet: every DJ battling tonight, A to Z, one row each
 * with their door tickets and a big +1. "Find a DJ" at the top narrows the
 * list as letters are typed. A mis-tap is taken back with −1, and a group
 * arriving together can be typed as one number (both under "More").
 *
 * Phone first, one-handed: the count moves the moment the button is pressed
 * (the database answers a beat later and has the last word), and a line under
 * the row says in words what was counted. Taps are sent one at a time, in
 * order (that's how server actions run), so quick taps all count.
 */
export function KnockoutDoorSheet({
  eventId,
  battles,
  locked,
  save = addKnockoutTickets,
}: {
  eventId: string;
  battles: DoorBattle[];
  /** Results are published: tickets can't change until the publish is undone. */
  locked: boolean;
  /** Where a tap is saved: the staff action, or a door iPad's own. */
  save?: (form: FormData) => Promise<TicketResult>;
}) {
  const fromProps = () => Object.fromEntries(battles.flatMap((b) => b.djs.map((d) => [d.id, d.tickets])));
  // What the database last said, per DJ; taps still on their way sit in `pending`.
  const [saved, setSaved] = useState<Record<string, number>>(fromProps);
  const [pending, setPending] = useState<Record<string, number>>({});
  const [flash, setFlash] = useState<Record<string, Flash>>({});
  const [several, setSeveral] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  // Numbers each confirmation, so an old one's timer never clears a newer one.
  const seq = useRef(0);
  // A fresh page from the server (after any tap, or someone else's) wins for
  // every DJ with nothing on its way.
  const propKey = JSON.stringify(fromProps());
  const [seenKey, setSeenKey] = useState(propKey);
  if (propKey !== seenKey) {
    setSeenKey(propKey);
    const fresh = JSON.parse(propKey) as Record<string, number>;
    setSaved((s) => {
      const next = { ...s };
      for (const [id, n] of Object.entries(fresh)) if (!pending[id]) next[id] = n;
      return next;
    });
  }

  const shown = (id: string) => Math.max(0, (saved[id] ?? 0) + (pending[id] ?? 0));
  // Taps still on their way to the database. Every tap is saved the moment it
  // lands; this only covers the second or so while it travels.
  const saving = Object.values(pending).some((n) => n !== 0);
  const failed = Object.values(flash).some((f) => !f.ok);
  // Two people on the door (two phones or iPads) see each other's taps: the
  // counts come back from the server every few seconds. Taps still on their
  // way are kept (see `pending` above), so a refresh never undoes one.
  const router = useRouter();
  useEffect(() => {
    if (locked) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 8000);
    return () => window.clearInterval(t);
  }, [router, locked]);

  // Leaving or refreshing mid-save asks first, so no tap is lost.
  useEffect(() => {
    if (!saving) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);
  const total = battles.reduce((n, b) => n + b.djs.reduce((m, d) => m + shown(d.id), 0), 0);

  async function send(djId: string, name: string, delta: number) {
    if (locked) return;
    if (delta < 0 && shown(djId) + delta < 0) return;
    setPending((p) => ({ ...p, [djId]: (p[djId] ?? 0) + delta }));
    const fd = new FormData();
    fd.set("dj_id", djId);
    fd.set("event_id", eventId);
    fd.set("delta", String(delta));
    let r: TicketResult;
    try {
      r = await save(fd);
    } catch {
      // No answer came back: the tap may have reached the database anyway, so
      // tapping again straight away could count it twice. Fetch the real count.
      r = {
        ok: false,
        djId,
        delta,
        message: "No answer (weak signal?), so it may or may not have counted. Wait a few seconds for the number above to update, then tap again only if it didn't go up.",
      };
      router.refresh();
    }
    setPending((p) => ({ ...p, [djId]: (p[djId] ?? 0) - delta }));
    seq.current += 1;
    const n = seq.current;
    if (r.ok) {
      setSaved((s) => ({ ...s, [djId]: r.tickets }));
      const what =
        delta > 0 ? `Added ${tix(delta)} for ${name}` : `Took back ${tix(-delta)} from ${name}`;
      setFlash((f) => ({
        ...f,
        [djId]: { ok: true, n, text: `${what}. Now ${tix(r.tickets)} = ${doorPoints(r.tickets)} points.` },
      }));
    } else {
      setFlash((f) => ({ ...f, [djId]: { ok: false, n, text: r.message.startsWith("No answer") ? r.message : `Not counted. ${r.message}` } }));
    }
    // A confirmation stays long enough to be read after looking up, then
    // goes (unless a newer one has replaced it). A problem stays.
    if (r.ok) {
      setTimeout(() => {
        setFlash((f) => {
          if (f[djId]?.n !== n) return f;
          const next = { ...f };
          delete next[djId];
          return next;
        });
      }, 8000);
    }
  }

  const list = alphabetical(battles);
  const shownList = list.filter((d) => matchesSearch(d.name, query));

  return (
    <div className="flex flex-col gap-3">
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
            return (
              <li key={d.id} className="flex flex-col">
                {first && !query && (
                  <p aria-hidden="true" className="mt-3 border-b border-bone/15 pb-1 font-mono text-sm font-bold text-haze first:mt-0">
                    {letter}
                  </p>
                )}
                <DjRow
                  name={d.name}
                  detail={`Battle ${d.battle} · vs ${d.vs}`}
                  tickets={shown(d.id)}
                  busy={Boolean(pending[d.id])}
                  locked={locked}
                  flash={flash[d.id] ?? null}
                  several={several[d.id] ?? ""}
                  setSeveral={(v) => setSeveral((s) => ({ ...s, [d.id]: v }))}
                  onAdd={(delta) => send(d.id, d.name, delta)}
                />
              </li>
            );
          })}
        </ul>
      )}

      {/* Sticky, so tonight's total stays in sight while scrolling. */}
      <div className="sticky bottom-0 -mx-1 rounded-xl border border-bone/15 bg-basement/95 px-4 py-3 backdrop-blur">
        <p className="text-base font-semibold text-bone">
          Night total: {tix(total)} · <span className="text-acid">{doorPoints(total)} points</span>
        </p>
        <p role="status" className={`mt-0.5 text-sm ${saving ? "text-gold" : failed ? "text-gold" : "text-bone-dim"}`}>
          {saving
            ? "Saving… don't close this page yet."
            : failed
              ? "A tap didn't save: see the message on that DJ and tap again."
              : "All taps saved ✓ Safe to refresh or close."}
        </p>
      </div>
    </div>
  );
}

/** "Find a DJ": stays at the top while scrolling. Shared with DJ check-in. */
export function SearchBox({
  value,
  onChange,
  count,
  total,
}: {
  value: string;
  onChange: (v: string) => void;
  count: number;
  total: number;
}) {
  return (
    <div className="sticky top-0 z-10 -mx-1 bg-basement/95 px-1 pb-2 pt-1 backdrop-blur">
      <div className="relative">
        <input
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Find a DJ…"
          aria-label="Find a DJ"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          className="min-h-14 w-full rounded-xl border-2 border-bone/25 bg-smoke px-4 pr-24 text-lg text-bone outline-none focus:border-haze"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="absolute right-2 top-1/2 min-h-11 -translate-y-1/2 rounded-lg border border-bone/25 px-3 text-sm font-semibold text-bone"
          >
            Clear
          </button>
        )}
      </div>
      <p className="mt-1 text-sm text-bone-dim">
        {value ? `${count} of ${total} DJs` : `${total} DJs tonight, A to Z`}
      </p>
    </div>
  );
}

/**
 * One DJ: name and battle on the left, their count and a big +1 on the right.
 * Take one back, or add a group at once, under "More".
 */
function DjRow({
  name,
  detail,
  tickets,
  busy,
  locked,
  flash,
  several,
  setSeveral,
  onAdd,
}: {
  name: string;
  detail: string;
  tickets: number;
  busy: boolean;
  locked: boolean;
  flash: Flash | null;
  several: string;
  setSeveral: (v: string) => void;
  onAdd: (delta: number) => void;
}) {
  const [more, setMore] = useState(false);
  const many = Number(several);
  const manyOk = Number.isInteger(many) && many > 0 && many <= 50;

  return (
    <div className={`border-b border-bone/10 py-2 ${tickets > 0 ? "bg-acid/[0.04]" : ""}`}>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="break-words text-[1.25rem] font-bold leading-tight text-bone">{name}</p>
          <p className="truncate text-sm text-bone-dim">{detail}</p>
        </div>
        <p
          aria-label={`${tix(tickets)} for ${name}`}
          className={`w-12 shrink-0 text-right font-mono text-[1.75rem] font-bold leading-none tabular-nums ${tickets ? "text-acid" : "text-bone-dim"}`}
        >
          {tickets}
        </p>
        <button
          type="button"
          onClick={() => setMore((m) => !m)}
          aria-expanded={more}
          aria-label={`More for ${name}: take one back or add several`}
          className="min-h-14 w-12 shrink-0 rounded-xl border border-bone/20 text-xl font-bold text-bone-dim"
        >
          ⋯
        </button>
        <button
          type="button"
          onClick={() => onAdd(1)}
          disabled={locked}
          aria-label={`Add 1 ticket for ${name}`}
          className="min-h-14 w-20 shrink-0 rounded-xl bg-acid text-xl font-bold text-basement transition-transform active:scale-[0.96] disabled:opacity-40 sm:w-28"
        >
          +1
        </button>
      </div>

      {more && (
        <div className="mt-2 flex items-stretch gap-2">
          <button
            type="button"
            onClick={() => onAdd(-1)}
            disabled={locked || tickets === 0}
            className="min-h-12 shrink-0 rounded-xl border border-gold/50 px-4 text-base font-semibold text-gold disabled:opacity-40"
          >
            −1 (take back)
          </button>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={50}
            value={several}
            onChange={(e) => setSeveral(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && manyOk) {
                e.preventDefault();
                onAdd(many);
                setSeveral("");
              }
            }}
            disabled={locked}
            placeholder="#"
            aria-label={`How many tickets to add for ${name}`}
            className="min-h-12 w-16 shrink-0 rounded-xl border border-bone/20 bg-basement px-2 text-center font-mono text-lg font-bold text-bone outline-none focus:border-acid disabled:opacity-40"
          />
          <button
            type="button"
            onClick={() => {
              onAdd(many);
              setSeveral("");
            }}
            disabled={locked || !manyOk}
            className="min-h-12 flex-1 rounded-xl border border-acid/40 bg-acid/[0.08] px-3 text-base font-semibold text-acid disabled:opacity-40"
          >
            {manyOk ? `Add ${many}` : "Add a group"}
          </button>
        </div>
      )}

      {(flash || busy) && (
        <p
          key={busy ? "busy" : flash?.n}
          role="status"
          className={`door-flash mt-2 rounded-lg border px-3 py-2 text-[0.9375rem] font-medium leading-snug ${
            !busy && flash && !flash.ok ? "border-gold/50 bg-gold/[0.1] text-gold" : "border-acid/50 bg-acid/[0.12] text-acid"
          }`}
        >
          {busy || !flash ? "Saving…" : flash.ok ? `✓ ${flash.text}` : flash.text}
        </p>
      )}
    </div>
  );
}
