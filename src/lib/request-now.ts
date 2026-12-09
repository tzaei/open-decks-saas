import "server-only";

import { connection } from "next/server";

/**
 * The current time, read at request time rather than during prerender.
 *
 * Two problems, one answer. `Date.now()` called straight from a component body
 * is flagged as an impure call during render — correctly, because a component
 * that reads the clock is not idempotent and the compiler cannot cache it. It
 * is also wrong under prerendering: the value would be frozen at build time,
 * so a page deciding "is voting still open?" would answer with whatever was
 * true when it was compiled.
 *
 * `connection()` is the documented way to say "this needs the request". It
 * stops prerendering at that point, and putting it in a plain async function
 * keeps the impure read out of any component body.
 */
export async function requestNow(): Promise<number> {
  await connection();
  return Date.now();
}
