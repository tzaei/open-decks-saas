"use client";

import { useState } from "react";

import { QrCode } from "../door/DoorDeviceSetup";

/**
 * A walk-in DJ's private profile link, as a QR code to scan on their own phone,
 * with copy and share for sending it instead.
 */
export function ProfileLinkBox({ link, name, expiresAt }: { link: string; name: string; expiresAt?: string | null }) {
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const until = expiresAt
    ? new Date(expiresAt).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" })
    : null;
  return (
    <div className="flex flex-col gap-3 rounded-xl border-2 border-haze bg-basement p-4">
      <p className="text-lg font-bold text-bone">{name}&apos;s profile: have them scan this</p>
      <p className="text-base text-bone-dim">
        On their phone: open the <strong className="text-bone">Camera</strong>, point it at this square and tap the link.
        They add their photo, bio, links, email and phone, and sign the agreement. About two minutes.
      </p>
      <QrCode text={link} />
      <div className="flex flex-wrap gap-2">
        {canShare && (
          <button
            type="button"
            onClick={() => navigator.share({ title: "Your Open Decks profile", url: link }).catch(() => {})}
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
      <p className="text-sm text-bone-dim">
        Works once{until ? `, until ${until}` : ""}. Or fill it in for them: DJs → {name} → Edit.
      </p>
    </div>
  );
}
