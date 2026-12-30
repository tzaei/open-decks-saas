/**
 * For tests only: templates now write placeholders for the venue's details
 * (brand.ts), filled in at send time. Tests that check what an email says
 * run their templates through this first, as The Warehouse, the venue the
 * templates were written for.
 */
import { fillBrand, type Brand } from "./brand.ts";

export const TEST_VENUE: Brand = {
  name: "The Warehouse at the Tavern",
  addressLine: "2301 Blake St",
  city: "Denver",
  site: "https://opendecks.taverndenver.com",
};

/** Every string in it filled in; values under an `html` key are filled as HTML. */
export function filled<T>(value: T, html = false): T {
  if (typeof value === "string") return fillBrand(value, TEST_VENUE, { html }) as T;
  if (Array.isArray(value)) return value.map((v) => filled(v, html)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, filled(v, html || k === "html")])) as T;
  }
  return value;
}

/**
 * A module with every function's result filled in, and every string export
 * filled: `const { signupS2 } = branded(await import("./email-s2.ts"))`.
 */
export function branded<M extends Record<string, unknown>>(mod: M): M {
  return Object.fromEntries(
    Object.entries(mod).map(([k, v]) => {
      if (typeof v === "function") {
        const fn = v as (...a: unknown[]) => unknown;
        return [k, (...args: unknown[]) => {
          const out = fn(...args);
          return out instanceof Promise ? out.then((r) => filled(r)) : filled(out);
        }];
      }
      return [k, filled(v)];
    }),
  ) as M;
}
