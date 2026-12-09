#!/usr/bin/env node
/**
 * Set or reset a staff password.
 *
 *   npm run admin:password
 *
 * Exists because Supabase's built-in mail is rate-limited to a couple of
 * messages an hour, so "email me a reset link" is exactly the thing that fails
 * on a show night. This talks to the auth admin API directly with the service
 * key already in .env.local — no email involved.
 *
 * The password is typed here and never printed, logged, or stored.
 */

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV = join(ROOT, ".env.local");

const bold = (s) => `\x1b[1m${s}\x1b[0m`;
const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const red = (s) => `\x1b[91m${s}\x1b[0m`;
const green = (s) => `\x1b[92m${s}\x1b[0m`;

if (!existsSync(ENV)) {
  console.log(red("No .env.local — run `npm run setup` first."));
  process.exit(1);
}

const env = Object.fromEntries(
  readFileSync(ENV, "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.trimStart().startsWith("#"))
    .map((l) => [
      l.slice(0, l.indexOf("=")).trim(),
      l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, ""),
    ]),
);

const URL_ = env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_ || !KEY) {
  console.log(red("Supabase isn't configured in .env.local."));
  process.exit(1);
}

const auth = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const rl = createInterface({ input: stdin, output: stdout });

console.log(bold("\n  Set a staff password\n"));

const { users = [] } = await (
  await fetch(`${URL_}/auth/v1/admin/users`, { headers: auth })
).json();

if (users.length === 0) {
  console.log(red("  There are no staff accounts yet."));
  rl.close();
  process.exit(1);
}

console.log(dim("  Existing staff:"));
for (const u of users) {
  console.log(dim(`    ${u.email}  [${u.app_metadata?.role ?? "no role"}]`));
}

const email = (await rl.question("\n  Which email? > ")).trim().toLowerCase();
const target = users.find((u) => u.email?.toLowerCase() === email);
if (!target) {
  console.log(red("\n  No account with that email."));
  rl.close();
  process.exit(1);
}

// Typed in the clear — Node has no portable hidden-input primitive, and the
// alternative (a generated password echoed to the screen) is no better. This
// is a local terminal on the machine that already holds the service key.
const password = await rl.question("  New password (min 8 chars) > ");
rl.close();

if (password.trim().length < 8) {
  console.log(red("\n  Too short — Supabase requires at least 8 characters."));
  process.exit(1);
}

const res = await fetch(`${URL_}/auth/v1/admin/users/${target.id}`, {
  method: "PUT",
  headers: { ...auth, "Content-Type": "application/json" },
  body: JSON.stringify({
    password: password.trim(),
    email_confirm: true,
    // Re-assert staff status, so this doubles as "make sure I can still get in".
    app_metadata: { ...(target.app_metadata ?? {}), role: "admin" },
  }),
});

if (!res.ok) {
  console.log(red(`\n  Failed: ${(await res.text()).slice(0, 200)}`));
  process.exit(1);
}

console.log(green(`\n  ✓ Password set for ${target.email} (role: admin)`));
console.log(dim("    Sign in at http://localhost:3000/admin/sign-in\n"));
