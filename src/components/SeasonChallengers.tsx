import Link from "next/link";
import { Fragment } from "react";

import { djPoints, type BattleDj, type PublicBattle, type PublicBattleNight, type PublicChallengers } from "@/lib/s2-challengers";
import { NightPills, type NightPill } from "./NightPills";
import { djPhoto } from "@/lib/dj-photo";
import { thumbUrl } from "@/lib/thumb";

/** Season 2's four stages, in plain words, for before the battles are set. */
export const SEASON_STAGES: { name: string; text: string }[] = [
  { name: "Open Decks nights", text: "DJs are drawn from the hat on Wednesdays and fans vote for 72 hours. Each night's DJs are ranked against each other." },
  { name: "Knockouts", text: "Every DJ still in plays one battle: the top seed against the bottom seed, meeting in the middle (with an odd number, the three lowest seeds play one three-way battle). The judges pick each winner. Bring your people: 2 points a ticket at the door." },
  { name: "Quarter Finals & Semi Finals", text: "The winners play for the judges' points. Only the top scores go through each round." },
  { name: "The Final Remix", text: "The last few play once more, and the judges crown the Season 2 winner." },
];

const longDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" });
const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" });
const denverDate = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Denver" });
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" }).replace(":00", "");

/**
 * Season 2's Knockouts, neon, phone first.
 *
 * Before the battles are locked: the four stages, explained. Once locked: the
 * pairings (top seed v bottom seed). Once the schedule is confirmed: the
 * battles night by night, "Wed, Nov 25 · #1 ALTITUDE vs #40 KALEIDO", and
 * each winner lit up once that night is published. With an odd field the
 * last battle is a three-way (the three lowest seeds), shown with all three.
 *
 * Server-rendered from public data only (the public_challenger_battles view):
 * no unpublished winner or score ever reaches it. Once a night is published,
 * each DJ's final points (judges' total + door tickets) show under their name.
 */
export function SeasonChallengers({
  data,
  heading = true,
  initialNight,
  now,
}: {
  data: PublicChallengers | null;
  heading?: boolean;
  /** Which Knockout night to open on (?ko=2 in a shared link), from 1. */
  initialNight?: number;
  /** The time of the request (for "tonight"). */
  now: number;
}) {
  if (!data) return <Explainer heading={heading} />;
  const threeWay = [...data.nights.flatMap((n) => n.battles), ...data.unscheduled].some((b) => b.c);
  return (
    <div>
      {heading && (
        <div className="flex flex-col items-center text-center">
          <p className="font-mono text-[0.68rem] uppercase tracking-[0.16em] text-bone-dim">
            Knockouts · {data.size} DJs · the judges decide every battle
          </p>
          <p className="neon-pink mt-4 font-neon text-[clamp(1.6rem,5vw,2.25rem)] leading-none tracking-[0.04em]">
            One battle each
          </p>
        </div>
      )}
      <p className="mx-auto mt-3 max-w-md text-center text-sm leading-relaxed text-bone">
        Seeded by how each DJ finished on their own Open Decks night. Top seed plays bottom seed, meeting in the middle
        {threeWay ? "; the three lowest seeds play one three-way battle, and one of them goes through" : ""}.
        Win and you&apos;re through to the Quarter Finals.
      </p>

      {(data.byes ?? (data.bye ? [data.bye] : [])).map((bye) => (
        <p
          key={bye.id}
          className="mx-auto mt-5 max-w-md rounded-2xl border border-haze/40 bg-black/45 px-4 py-3 text-center text-[0.95rem] text-bone"
        >
          <span className="font-mono text-[0.7rem] font-bold text-haze">#{bye.a.seed}</span>{" "}
          <Link href={`/djs/${bye.a.slug}`} className="font-semibold text-white">
            {bye.a.name}
          </Link>{" "}
          goes straight through to the Quarter Finals.
        </p>
      ))}

      {data.nights.length > 0 && (
        <div className="mt-8">
          <KnockoutNights nights={data.nights} initialNight={initialNight} now={now} />
        </div>
      )}

      {data.unscheduled.length > 0 && (
        <section className="mx-auto mt-8 max-w-2xl">
          <div className="mb-3 border-b border-haze/30 pb-2 text-center">
            <h3 className="neon-amber font-neon text-[1.5rem] font-normal leading-none tracking-[0.03em] [font-stretch:normal]">
              The battles
            </h3>
            <p className="mt-1.5 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-bone-dim">
              {data.confirmed ? "Night to be confirmed" : "Nights coming soon · every DJ is emailed theirs"}
            </p>
          </div>
          <NightBattles battles={data.unscheduled} />
        </section>
      )}
    </div>
  );
}

/**
 * The Knockout nights as buttons, like the Open Decks nights: Night 1, 2, 3
 * with their dates, one night's battles at a time. It opens on tonight's
 * night, else the next one coming, else the last one played. A shared link
 * with ?ko=2 opens on that night.
 */
function KnockoutNights({ nights, initialNight, now }: { nights: PublicBattleNight[]; initialNight?: number; now: number }) {
  const today = denverDate(now);
  const pills: NightPill[] = nights.map((n, i) => {
    const day = denverDate(Date.parse(n.startsAt));
    const done = n.battles.length > 0 && n.battles.every((b) => b.winnerId);
    return {
      number: i + 1,
      date: shortDay(n.startsAt),
      open: true,
      status: done ? "results" : day === today ? "tonight" : day < today ? "closed" : "set",
      ...(!done && day < today ? { note: "Results soon" } : {}),
    };
  });
  const tonight = nights.findIndex((n) => denverDate(Date.parse(n.startsAt)) === today);
  const next = nights.findIndex((n) => denverDate(Date.parse(n.startsAt)) > today);
  const chosen =
    initialNight && initialNight >= 1 && initialNight <= nights.length
      ? initialNight
      : tonight >= 0
        ? tonight + 1
        : next >= 0
          ? next + 1
          : nights.length;
  if (nights.length === 1) return <NightSection night={nights[0]!} />;
  return (
    <NightPills
      word="Night"
      param="ko"
      label="Knockout nights"
      pills={pills}
      initial={chosen}
      panels={nights.map((n) => (
        <NightSection key={n.id} night={n} />
      ))}
    />
  );
}

/** One Knockout night: its date and doors, then its battles. */
function NightSection({ night: n }: { night: PublicBattleNight }) {
  return (
    <section className="mx-auto max-w-2xl">
      <div className="mb-3 border-b border-haze/30 pb-2 text-center">
        <h3 className="neon-amber font-neon text-[1.5rem] font-normal leading-none tracking-[0.03em] [font-stretch:normal]">
          {longDay(n.startsAt)}
        </h3>
        <p className="mt-1.5 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-bone-dim">
          {n.label} · doors {clock(n.doorsAt ?? n.startsAt)} · {n.battles.length} battle{n.battles.length === 1 ? "" : "s"}
        </p>
      </div>
      <NightBattles battles={n.battles} />
    </section>
  );
}

function Explainer({ heading }: { heading: boolean }) {
  return (
    <div className="mx-auto max-w-md">
      {heading && (
        <p className="neon-pink text-center font-neon text-[clamp(1.6rem,5vw,2.25rem)] leading-none tracking-[0.04em]">
          How Season 2 runs
        </p>
      )}
      <ol className="mt-6 flex flex-col gap-3">
        {SEASON_STAGES.map((s, i) => (
          <li key={s.name} className="rounded-2xl border border-bone/15 bg-black/45 px-4 py-3">
            <p className="font-mono text-[0.7rem] font-bold uppercase tracking-[0.16em] text-haze">
              {i + 1} · {s.name}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-bone">{s.text}</p>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-center text-xs leading-relaxed text-bone-dim">
        The Knockout battles go up here once Open Decks voting is over.
      </p>
    </div>
  );
}

/**
 * One night's battles, strongest first: the head-to-heads two by two, and the
 * three-way battle on its own full-width card at the bottom so it never
 * breaks the grid.
 */
function NightBattles({ battles }: { battles: PublicBattle[] }) {
  const threeWays = battles.filter((b) => b.c);
  // Strongest first.
  const pairs = [...battles.filter((b) => !b.c)].sort((x, y) => x.a.seed - y.a.seed);
  return (
    <>
      <ol className="grid gap-3 sm:grid-cols-2">
        {pairs.map((b, i) => (
          // An odd count would leave the last battle alone in a row: give it the whole row.
          <li key={b.id} className={pairs.length % 2 === 1 && i === pairs.length - 1 ? "sm:col-span-2" : undefined}>
            <BattleCard b={b} />
          </li>
        ))}
      </ol>
      {threeWays.map((b) => (
        <div key={b.id} className="mt-3">
          <BattleCard b={b} />
        </div>
      ))}
    </>
  );
}

type FighterState = "open" | "won" | "saved" | "lost";

/**
 * A battle as a face-off: the DJs side by side, photo, name and seed, a VS
 * badge between them. Once published, the winner glows with their points and
 * "Through"; a DJ the judges saved shows "Saved · through"; the rest dim. Two DJs, or three for the three-way.
 */
function BattleCard({ b }: { b: PublicBattle }) {
  const decided = Boolean(b.winnerId);
  const state = (dj: BattleDj): FighterState =>
    !decided ? "open" : b.winnerId === dj.id ? "won" : (b.savedIds ?? []).includes(dj.id) ? "saved" : "lost";
  const djs = [b.a, b.b, b.c].filter((d): d is BattleDj => Boolean(d));
  const three = djs.length === 3;
  const label = three ? "Three-way battle · one goes through" : null;
  return (
    <div
      className={`relative overflow-hidden rounded-2xl border bg-gradient-to-b from-black/60 to-black/30 ${
        decided
          ? "border-haze/45 shadow-[0_0_24px_-10px_var(--color-haze)]"
          : three
              ? "border-haze/30"
              : "border-bone/12"
      }`}
    >
      {label && (
        <p
          className={`border-b px-3 py-1.5 text-center font-mono text-[0.6rem] font-bold uppercase tracking-[0.2em] ${
            "border-bone/10 text-haze"
          }`}
        >
          {label}
        </p>
      )}
      <div
        className={`grid items-center px-2 py-4 ${
          three ? "grid-cols-[1fr_auto_1fr_auto_1fr]" : "grid-cols-[1fr_auto_1fr]"
        }`}
      >
        {djs.map((dj, i) => (
          <Fragment key={dj.id}>
            {i > 0 && <VsBadge />}
            <Fighter dj={dj} state={state(dj)} />
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function VsBadge() {
  return (
    <span
      aria-label="versus"
      className="mx-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-haze/35 bg-black font-mono text-[0.6rem] font-bold uppercase tracking-[0.08em] text-haze"
    >
      vs
    </span>
  );
}

function Fighter({ dj, state }: { dj: BattleDj; state: FighterState }) {
  const pts = djPoints(dj);
  const size = 64;
  const src = thumbUrl(
    djPhoto({
      id: dj.id,
      stage_name: dj.name,
      slug: dj.slug,
      photo_url: dj.photoUrl,
      has_press_photo: dj.hasPressPhoto,
      default_photo_id: dj.defaultPhotoId,
    }),
    size * 2,
  )!;
  return (
    <Link
      href={`/djs/${dj.slug}`}
      className={`group flex min-w-0 flex-col items-center gap-1.5 rounded-xl px-1 py-1 text-center transition-colors hover:bg-haze/10 ${
        state === "lost" ? "opacity-45" : ""
      }`}
    >
      <span
        className={`relative shrink-0 overflow-hidden rounded-full border-2 h-16 w-16 ${
          state === "won" ? "border-haze shadow-[0_0_14px_var(--color-haze)]" : "border-bone/15 group-hover:border-haze/50"
        }`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" className="h-full w-full object-cover object-[50%_28%]" />
      </span>
      <span
        className={`w-full truncate text-[0.95rem] leading-tight ${
          state === "won"
            ? "font-semibold text-white [text-shadow:0_0_10px_var(--color-haze)]"
            : state === "lost"
              ? "text-bone-dim line-through decoration-bone/30"
              : "font-medium text-bone"
        }`}
      >
        {dj.name}
      </span>
      <span className="flex items-center gap-1.5 font-mono text-[0.62rem] uppercase tracking-[0.12em]">
        <span className={state === "won" ? "text-[#ffd9ee]" : "text-haze"}>#{dj.seed}</span>
        {/* Published only: their final points (judges' total + door tickets). */}
        {state !== "open" && pts !== null && <span className="text-bone-dim">· {pts} pts</span>}
      </span>
      {state === "won" && (
        <span className="rounded-full bg-haze/20 px-2 py-0.5 font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-haze">
          Through
        </span>
      )}
      {state === "saved" && (
        <span className="rounded-full border border-haze/50 px-2 py-0.5 font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-haze">
          Saved · through
        </span>
      )}
    </Link>
  );
}
