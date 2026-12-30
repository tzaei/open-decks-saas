"use client";

import { useActionState, useState } from "react";

import { qrPath } from "@/lib/qr";
import { createDoorDevice, revokeDoorDevice, type DeviceResult } from "./device-actions";

export type DeviceRow = { id: string; label: string; status: string; claimed: boolean };

/** The setup link as a QR code: black on white (cameras need the light background), drawn here. */
export function QrCode({ text }: { text: string }) {
  const { d, size } = qrPath(text);
  return (
    <div className="mx-auto w-full max-w-[18rem] rounded-xl bg-white p-2">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label="QR code for the setup link"
        shapeRendering="crispEdges"
        className="block h-auto w-full"
      >
        <rect width={size} height={size} fill="#fff" />
        <path d={d} fill="#000" />
      </svg>
    </div>
  );
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" });

/** The "Door iPads" box: make a setup code, and the list with Turn off. */
export function DoorDeviceSetup({ rows, host }: { rows: DeviceRow[]; host: string }) {
  const [result, make, pending] = useActionState<DeviceResult, FormData>(createDoorDevice, null);
  const [copied, setCopied] = useState(false);
  const address = `${host}/door`;
  const link = result?.ok ? `https://${host}/door?code=${result.code.replace("-", "")}` : "";
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <section aria-labelledby="door-ipads" className="flex flex-col gap-4 rounded-2xl border border-haze/35 bg-haze/[0.05] p-4 sm:p-5">
      <div>
        <h2 id="door-ipads" className="text-lg font-bold text-bone">
          Door iPad or phone
        </h2>
        <p className="mt-1 text-[0.9375rem] leading-snug text-bone-dim">
          Whoever is on the door can use an iPad or their own phone. It can{" "}
          <strong className="text-bone">only count door tickets and check DJs in</strong>{" "}for tonight&apos;s Knockout
          night: no password, no sign-in, nothing else in the admin.
        </p>
        <p className="mt-2 text-base font-semibold text-haze">
          Type a name below and tap <strong>Get a QR code</strong>. Then scan it with the door phone&apos;s camera.
        </p>
      </div>

      {result?.ok ? (
        <div className="flex flex-col gap-3 rounded-xl border-2 border-haze bg-basement p-4">
          <p className="text-lg font-bold text-bone">Easiest: scan this with the door phone or iPad</p>
          <p className="text-base text-bone-dim">
            Open the <strong className="text-bone">Camera</strong>, point it at this square, tap the link that pops up,
            then tap <strong className="text-bone">Set up</strong>. Done.
          </p>
          <QrCode text={link} />

          <p className="mt-2 text-base font-semibold text-bone">Or text them the link</p>
          <p className="text-sm text-bone-dim">They tap it, then tap Set up.</p>
          <div className="flex flex-wrap gap-2">
            {canShare && (
              <button
                type="button"
                onClick={() => navigator.share({ title: "Door tickets", text: "Tap to set up door tickets:", url: link }).catch(() => {})}
                className="min-h-12 flex-1 rounded-xl bg-haze px-4 text-base font-bold text-basement"
              >
                Send the link…
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {});
              }}
              className="min-h-12 flex-1 rounded-xl border-2 border-haze px-4 text-base font-bold text-haze"
            >
              {copied ? "Copied ✓" : "Copy the link"}
            </button>
          </div>
          <p className="break-all font-mono text-sm text-bone-dim">{link}</p>

          <p className="mt-2 text-base font-semibold text-bone">Or on the iPad or phone itself:</p>
          <ol className="flex flex-col gap-2 text-base leading-snug text-bone">
            <li>
              <span className="font-bold text-haze">1.</span> Open the browser and go to{" "}
              <strong className="break-all font-mono text-haze">{address}</strong>
            </li>
            <li>
              <span className="font-bold text-haze">2.</span> Type this code and tap <strong>Set up</strong>:
            </li>
          </ol>
          <p
            aria-label={`Setup code ${result.code.split("").join(" ")}`}
            className="select-all text-center font-mono text-[2.75rem] font-bold leading-none tracking-[0.12em] text-bone sm:text-[3.5rem]"
          >
            {result.code}
          </p>
          <p className="text-sm text-bone-dim">
            For &ldquo;{result.label}&rdquo;. The link and code work once, until {time(result.expiresAt)}. After that, make a new one.
          </p>
        </div>
      ) : null}
      {(
        <form action={make} onSubmit={() => setCopied(false)} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex flex-1 flex-col gap-1">
            <span className="text-sm font-semibold text-bone">Name it (whose phone, or which iPad)</span>
            <input
              name="label"
              maxLength={60}
              placeholder="Front door iPad, or Sam's phone"
              className="min-h-12 rounded-xl border border-bone/20 bg-basement px-3 text-base text-bone outline-none focus:border-haze"
            />
          </label>
          <button
            type="submit"
            disabled={pending}
            className="min-h-12 rounded-xl bg-haze px-5 text-base font-bold text-basement disabled:opacity-50"
          >
            {pending ? "Making the QR code…" : result?.ok ? "Get another QR code" : "Get a QR code"}
          </button>
        </form>
      )}
      {result && !result.ok && <p className="text-sm text-gold">{result.message}</p>}

      {rows.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold uppercase tracking-wide text-bone-dim">Set up now</p>
          <ul className="flex flex-col gap-2">
            {rows.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-bone/15 bg-basement px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-base font-semibold text-bone">{r.label}</p>
                  <p className="text-sm text-bone-dim">{r.status}</p>
                </div>
                <form
                  action={revokeDoorDevice}
                  onSubmit={(e) => {
                    if (!window.confirm(`Turn off "${r.label}"? It stops counting tickets straight away.`)) e.preventDefault();
                  }}
                >
                  <input type="hidden" name="id" value={r.id} />
                  <button
                    type="submit"
                    className="min-h-11 rounded-xl border border-gold/50 px-4 text-sm font-semibold text-gold"
                  >
                    {r.claimed ? "Turn off" : "Cancel code"}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-sm leading-snug text-bone-dim">
        Lost the iPad, someone left, or done for the season? Tap <strong>Turn off</strong>. It stops working straight
        away. Tip: on an iPad, Settings → Accessibility → Guided Access keeps it on this one page.
      </p>
    </section>
  );
}
