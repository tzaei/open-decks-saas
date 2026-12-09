import "server-only";

/**
 * Cloudflare Turnstile verification.
 *
 * The distinction that matters is between a challenge that *failed* and one
 * that never *ran*.
 *
 * A token that is present and rejected is a signal: something answered the
 * challenge wrongly, and that is worth refusing.
 *
 * A missing token is not a signal. The widget fails to load for reasons that
 * have nothing to do with the visitor — an ad blocker, a corporate DNS filter,
 * a flaky connection, a hostname the widget was never told about. Refusing
 * those people means a real voter, standing in the room, is told they might not
 * be a person. The form already tells them "we'll check it another way", and
 * this is that promise being kept.
 *
 * What still holds them: one vote per person per day, the per-IP registration
 * cap, and the emailed code. Turnstile was always the outer layer, not the
 * load-bearing one.
 */
export async function verifyTurnstile(
  token: string | undefined,
  ip: string | null,
): Promise<{ ok: boolean; reason?: string }> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return { ok: true };

  // The challenge never ran. See the note above — this is deliberately open.
  if (!token) return { ok: true, reason: "widget-unavailable" };

  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);

  try {
    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", body },
    );
    const data = (await res.json()) as {
      success: boolean;
      "error-codes"?: string[];
    };
    return data.success
      ? { ok: true }
      : { ok: false, reason: data["error-codes"]?.join(",") ?? "failed" };
  } catch {
    // A Cloudflare outage should not stop the room from voting.
    return { ok: true, reason: "verification-unavailable" };
  }
}
