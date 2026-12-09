"use client";

import { useEffect, useRef } from "react";

type Side = "left" | "right";

type Props = {
  side: Side;
  /**
   * "corner" — cropped into the viewport edge, framing the content.
   * "center" — one deck turning directly behind the headline. The label goes
   * blank in this mode: the headline is already the wordmark, and printing it
   * again underneath would be an echo, not a design.
   */
  variant?: "corner" | "center" | "solid";
  /**
   * Solid-variant record color. One flat color per disc rather than the
   * hero's dyed sweep — a wall of tie-dye reads as wallpaper, while a set of
   * plain colored records reads as a stack of records.
   */
  color?: string;
  /**
   * Whether scroll velocity nudges the spin. True for the hero platter, where
   * it feels like a hand on the record; false for background decks, where
   * everything lurching at once on scroll is just noise.
   */
  scrollReactive?: boolean;
  className?: string;
  /** Escape hatch for positioning that can't be expressed as utility classes. */
  style?: React.CSSProperties;
};

/**
 * The signature element: an oversized platter treated as a real object.
 *
 * It spins slowly on its own and speeds up with scroll velocity, the way a
 * record responds to a hand on it — then settles back. Rotation is written
 * straight to a CSS custom property inside a rAF loop, so it never touches
 * React state and never triggers a re-render. Framer Motion drives UI
 * transitions elsewhere; a continuous loop like this is cheaper raw.
 *
 * Under prefers-reduced-motion the loop is never started at all.
 */
export function Platter({
  side,
  variant = "corner",
  color = "#ff3eb5",
  scrollReactive = true,
  className = "",
  style,
}: Props) {
  const centered = variant === "center";
  const solid = variant === "solid";
  const discRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const disc = discRef.current;
    if (!disc) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;

    // Idle drift, degrees per second. A 33⅓ RPM record is 200°/s, which is far
    // too fast to sit behind text — this reads as "turning", not "spinning".
    const IDLE = side === "left" ? 7 : -7;
    const direction = Math.sign(IDLE);

    let angle = side === "left" ? 0 : 24;
    let boost = 0;
    let lastScrollY = window.scrollY;
    let lastTime = performance.now();
    let frame = 0;
    let running = true;

    const onScroll = () => {
      if (!scrollReactive) return;
      const delta = window.scrollY - lastScrollY;
      lastScrollY = window.scrollY;
      // Scroll velocity nudges the platter; clamped so a flick can't spin it
      // into a blur on a phone.
      boost = Math.max(-260, Math.min(260, boost + delta * 2.2));
    };

    const tick = (now: number) => {
      if (!running) return;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      angle += (IDLE + boost * direction) * dt;
      // Exponential settle back to idle — the record finding its speed again.
      boost *= Math.exp(-dt * 2.6);
      if (Math.abs(boost) < 0.4) boost = 0;

      disc.style.setProperty("--spin", `${angle.toFixed(2)}deg`);
      frame = requestAnimationFrame(tick);
    };

    // Pause entirely when the hero is off screen: no work for a page nobody
    // is looking at, which matters on venue wifi and a mid-range phone.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !running) {
          running = true;
          lastTime = performance.now();
          frame = requestAnimationFrame(tick);
        } else if (!entry.isIntersecting && running) {
          running = false;
          cancelAnimationFrame(frame);
        }
      },
      { threshold: 0 },
    );
    observer.observe(disc);

    if (scrollReactive) {
      window.addEventListener("scroll", onScroll, { passive: true });
    }
    frame = requestAnimationFrame(tick);

    return () => {
      running = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, [side, scrollReactive]);

  return (
    <div
      className={`pointer-events-none absolute aspect-square select-none ${className}`}
      style={style}
      aria-hidden="true"
    >
      <div
        ref={discRef}
        className="absolute inset-0 [transform:rotate(var(--spin,0deg))] will-change-transform"
      >
        {/* A plain colored record: black vinyl, one ink, visible grooves.
            Used for the background decks, where a wall of tie-dye would read as
            wallpaper — a set of flat-colored records reads as records. */}
        {solid ? (
          <div className="absolute inset-0">
            <div
              className="absolute inset-0 rounded-full"
              style={{
                background: `radial-gradient(circle at 38% 30%,
                  color-mix(in srgb, ${color} 24%, #0d0d12) 0%,
                  color-mix(in srgb, ${color} 12%, #0b0b0e) 46%,
                  #0b0b0e 100%)`,
              }}
            />
          </div>
        ) : (
          <>
        {/* The dye. Two conic sweeps at different angles bleed into each other,
            which is what makes the rotation obvious: color sectors travel past
            a fixed point instead of concentric rings sitting still. Still light
            rather than paint — every hue is mixed down into the basement dark,
            and a radial pass sinks the middle so type stays readable on top. */}
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background: `conic-gradient(from 0deg,
              #14060f 0deg,
              #ff2ea8 38deg,
              #8d1568 76deg,
              #2a0a20 104deg,
              #0f1408 138deg,
              #a8e625 178deg,
              #4c7016 210deg,
              #0d1410 238deg,
              #1b6bb8 282deg,
              #4fa6f5 306deg,
              #14304d 334deg,
              #14060f 360deg)`,
            opacity: centered ? 0.86 : 0.7,
          }}
        />
        {/* Sink the middle and the rim so the swirl reads as light caught on a
            dark object rather than a painted pinwheel — the color survives as a
            band across the playing surface, which is where light actually lands
            on a record. */}
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background: `radial-gradient(circle at 50% 50%,
              #0b0b0e 0%,
              rgba(11,11,14,0.96) 24%,
              rgba(11,11,14,0.55) 40%,
              rgba(11,11,14,0.35) 62%,
              rgba(11,11,14,0.6) 86%,
              rgba(11,11,14,0.9) 100%)`,
          }}
        />
          </>
        )}

        <svg viewBox="0 0 400 400" className="relative h-full w-full">
          {/* Rim edge. Without it the disc has no silhouette against the page
              and simply dissolves into the background on a small screen. */}
          <circle
            cx="200"
            cy="200"
            r="197"
            fill="none"
            stroke={solid ? color : "#4a4a59"}
            strokeWidth={solid ? 2.5 : centered ? 2 : 1.2}
            opacity={solid ? 0.5 : centered ? 0.9 : 0.6}
          />

          {/* Grooves on the dyed disc. Cut in black rather than drawn in light,
              so they only show where the dye is bright and disappear into the
              sunk middle and rim — which is how grooves behave on a real record
              under a single light, and why they never reach the type sitting on
              top. Fine pitch with a heavier ring every sixth: enough to read as
              vinyl at a glance, not enough to notice while reading. */}
          {!solid && (
            <g>
              {Array.from({ length: 46 }, (_, i) => 188 - i * 2.05).map((r, i) => (
                <circle
                  key={r}
                  cx="200"
                  cy="200"
                  r={r}
                  fill="none"
                  stroke="#000"
                  strokeWidth={i % 6 === 0 ? 0.85 : 0.5}
                  opacity={i % 6 === 0 ? 0.2 : 0.12}
                />
              ))}
              {/* The run-out: where the grooves stop and the label begins. */}
              <circle
                cx="200"
                cy="200"
                r="94"
                fill="none"
                stroke="#000"
                strokeWidth="1"
                opacity="0.22"
              />
            </g>
          )}

          {/* Grooves, a run-out band, and a printed label — the three things
              that make a dark circle read as a record rather than a dot. */}
          {solid && (
            <g>
              {Array.from({ length: 26 }, (_, i) => 190 - i * 4.6).map((r, i) => (
                <circle
                  key={r}
                  cx="200"
                  cy="200"
                  r={r}
                  fill="none"
                  stroke={color}
                  strokeWidth={i % 4 === 0 ? 1.1 : 0.6}
                  opacity={i % 4 === 0 ? 0.3 : 0.16}
                />
              ))}
              <circle
                cx="200"
                cy="200"
                r="78"
                fill="none"
                stroke={color}
                strokeWidth="1.4"
                opacity="0.35"
              />
              <circle cx="200" cy="200" r="70" fill={color} opacity="0.82" />
              <circle
                cx="200"
                cy="200"
                r="70"
                fill="none"
                stroke="#0b0b0e"
                strokeWidth="1.5"
                opacity="0.5"
              />
              {/* Spindle hole, and a mark on the label so the spin is visible. */}
              <rect
                x="196"
                y="140"
                width="8"
                height="26"
                rx="2"
                fill="#0b0b0e"
                opacity="0.45"
              />
              <circle cx="200" cy="200" r="7" fill="#0b0b0e" />
            </g>
          )}

          {/* Label — the OPEN DECKS mark, as it would actually be printed.
              In the centered variant the label carries no ring at all: anything
              drawn there lands directly behind the prize, and gold on gold was
              reading as a stray circle around the number. */}
          {!centered && !solid && <circle cx="200" cy="200" r="66" fill="#141419" />}
          {!centered && !solid && (
            <circle
              cx="200"
              cy="200"
              r="66"
              fill="none"
              stroke="#e7b857"
              strokeWidth="1.5"
              opacity="0.55"
            />
          )}
          {!centered && !solid && (
            <>
              <text
                x="200"
                y="192"
                textAnchor="middle"
                fontFamily="var(--font-display), sans-serif"
                fontWeight="800"
                fontSize="27"
                letterSpacing="1.5"
                fill="#ff3eb5"
                opacity="0.92"
              >
                OPEN
              </text>
              <text
                x="200"
                y="220"
                textAnchor="middle"
                fontFamily="var(--font-display), sans-serif"
                fontWeight="800"
                fontSize="27"
                letterSpacing="1.5"
                fill="#ff3eb5"
                opacity="0.92"
              >
                DECKS
              </text>
              <text
                x="200"
                y="244"
                textAnchor="middle"
                fontFamily="var(--font-mono), monospace"
                fontSize="8.5"
                letterSpacing="2.4"
                fill="#a8a49b"
              >
                DENVER
              </text>
            </>
          )}
          {/* The one thing that has to survive: a faint label edge and a
              spindle hole, so the shape still reads as a record rather than a
              colored circle. Barely there on purpose — anything stronger sits
              directly behind the prize and competes with it. */}
          {centered && (
            <>
              <circle
                cx="200"
                cy="200"
                r="64"
                fill="none"
                stroke="#ede9df"
                strokeWidth="1"
                opacity="0.09"
              />
              <circle cx="200" cy="200" r="6" fill="#0b0b0e" opacity="0.55" />
            </>
          )}
          {!centered && !solid && <circle cx="200" cy="200" r="5" fill="#0b0b0e" />}
        </svg>
      </div>

      {/* Fixed light and fixed hardware, sitting still while the record turns
          underneath. The uplight belongs to the room, not to the disc — if it
          rotated with the vinyl it would read as painted-on. */}
      <svg
        viewBox="0 0 400 400"
        className="absolute inset-0 h-full w-full overflow-visible"
      >
        <defs>
          <linearGradient
            id={`glint-${side}`}
            x1={side === "left" ? "100%" : "0%"}
            y1="100%"
            x2={side === "left" ? "40%" : "60%"}
            y2="0%"
          >
            <stop
              offset="0%"
              stopColor={side === "left" ? "#b8f135" : "#ff3eb5"}
              stopOpacity={centered ? "0.5" : "0.85"}
            />
            <stop
              offset="100%"
              stopColor={side === "left" ? "#b8f135" : "#ff3eb5"}
              stopOpacity="0"
            />
          </linearGradient>
          <linearGradient id={`glint2-${side}`} x1="0%" y1="0%" x2="60%" y2="100%">
            <stop offset="0%" stopColor="#ff3eb5" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#ff3eb5" stopOpacity="0" />
          </linearGradient>
          <filter
            id={`soften-${side}`}
            x="-20%"
            y="-20%"
            width="140%"
            height="140%"
          >
            <feGaussianBlur stdDeviation={centered ? 3.5 : 1.2} />
          </filter>
        </defs>

        {/* Rakes of color along the rims that face the room — light landing on
            the record, not paint applied to it. Softened, because a hard line
            reads as a drawn gauge rather than a reflection. */}
        <g filter={`url(#soften-${side})`} opacity={solid ? 0 : 1}>
          <path
            d={
              side === "left"
                ? "M 372 232 A 190 190 0 0 0 276 44"
                : "M 28 232 A 190 190 0 0 1 124 44"
            }
            fill="none"
            stroke={`url(#glint-${side})`}
            strokeWidth={centered ? 5 : 6}
            strokeLinecap="round"
          />
          {/* The opposite rim picks up the magenta haze from across the room. */}
          {centered && (
            <path
              d="M 34 158 A 190 190 0 0 0 148 372"
              fill="none"
              stroke={`url(#glint2-${side})`}
              strokeWidth="5"
              strokeLinecap="round"
            />
          )}
        </g>

      </svg>
    </div>
  );
}
