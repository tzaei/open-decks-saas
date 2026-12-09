#!/usr/bin/env node
/**
 * One-command Supabase setup.
 *
 * Asks four questions, writes .env.local, applies the schema, and checks the
 * result. Nothing to look up twice, nothing to put in the right slot by hand —
 * the whole point is that you paste what you're asked for and stop thinking
 * about it.
 */

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV = join(ROOT, ".env.local");

const bold = (s) => `\x1b[1m${s}\x1b[0m`;
const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const pink = (s) => `\x1b[95m${s}\x1b[0m`;
const green = (s) => `\x1b[92m${s}\x1b[0m`;
const red = (s) => `\x1b[91m${s}\x1b[0m`;

const rl = createInterface({ input: stdin, output: stdout });

/** Keep asking until the answer looks right. Wrong values fail confusingly later. */
async function ask(question, hint, validate) {
  for (;;) {
    console.log("\n" + bold(question));
    if (hint) console.log(dim("  " + hint));
    const answer = (await rl.question("  > ")).trim();
    const problem = validate(answer);
    if (!problem) return answer;
    console.log(red("  " + problem));
  }
}

/**
 * Both the direct and pooled connection strings carry the project ref, and the
 * API URL is only ever `https://<ref>.supabase.co`. So we derive it rather than
 * making anyone hunt for it in the dashboard.
 *
 *   postgresql://postgres:pw@db.abcdefg.supabase.co:5432/postgres
 *   postgresql://postgres.abcdefg:pw@aws-0-us-east-1.pooler.supabase.com:6543/…
 */
function projectRefFrom(connectionString) {
  return (
    connectionString.match(/@db\.([a-z0-9]{16,})\.supabase\.(?:co|in)/i)?.[1] ??
    connectionString.match(/\/\/postgres\.([a-z0-9]{16,}):/i)?.[1] ??
    null
  );
}

/** A database on this machine — `supabase start`, or a plain local Postgres. */
function isLocal(connectionString) {
  return /(?:@|\/\/)(?:127\.0\.0\.1|localhost)|host=\//.test(connectionString);
}

console.log(pink("\n  OPEN DECKS — Supabase setup"));
console.log(dim("  Three questions. Everything else is automatic.\n"));
console.log(dim("  In your Supabase project, click the green Connect button at"));
console.log(dim("  the top. All three answers are on that one panel.\n"));

const dbUrl = await ask(
  "1/3  Database connection string",
  "Connect → Direct connection (or ORMs). Starts with postgresql:// — replace [YOUR-PASSWORD] with your database password",
  (v) => {
    if (!v.startsWith("postgres")) return "That should start with postgresql://";
    if (/\[YOUR-PASSWORD\]/i.test(v))
      return "Replace [YOUR-PASSWORD] with your actual database password";
    if (!projectRefFrom(v) && !isLocal(v))
      return "That doesn't look like a Supabase connection string — copy the whole thing from Connect";
    return null;
  },
);

const ref = projectRefFrom(dbUrl);
let url;
if (ref) {
  url = `https://${ref}.supabase.co`;
  console.log(green(`\n  ✓ Project URL worked out for you: ${url}`));
} else {
  url = await ask(
    "1b/3  API URL",
    "That's a local database. For `supabase start` this is http://127.0.0.1:54321",
    (v) => (v.startsWith("http") ? null : "That should start with http"),
  );
}

const publishable = await ask(
  "2/3  Publishable key",
  "Settings → API Keys → Publishable key. Starts with sb_publishable_ (an older eyJ… anon key works too)",
  (v) =>
    v.startsWith("sb_publishable_") || v.startsWith("eyJ")
      ? null
      : "That should start with sb_publishable_ (or eyJ for a legacy anon key)",
);

const secret = await ask(
  "3/3  Secret key",
  "Settings → API Keys → Secret keys → click the eye to reveal. Starts with sb_secret_",
  (v) => {
    if (v.startsWith("sb_publishable_"))
      return "That's the publishable key — you want the one under Secret keys";
    return v.startsWith("sb_secret_") || v.startsWith("eyJ")
      ? null
      : "That should start with sb_secret_ (or eyJ for a legacy service_role key)";
  },
);

rl.close();

// Reuse the voter secrets if they already exist; regenerating them would
// orphan every email already stored under the old key.
const previous = existsSync(ENV) ? readFileSync(ENV, "utf8") : "";
const carried = (name) =>
  previous.match(new RegExp(`^${name}=(.+)$`, "m"))?.[1]?.trim() ||
  randomBytes(32).toString("hex");

const env = `# Local environment. Never commit this file.
# Written by \`npm run setup\`.

NEXT_PUBLIC_SUPABASE_URL=${url}
NEXT_PUBLIC_SUPABASE_ANON_KEY=${publishable}
SUPABASE_SERVICE_ROLE_KEY=${secret}

# Voter identity secrets. Changing VOTER_EMAIL_KEY makes every stored email
# unreadable — treat it like a database password.
VOTER_EMAIL_PEPPER=${carried("VOTER_EMAIL_PEPPER")}
VOTER_EMAIL_KEY=${carried("VOTER_EMAIL_KEY")}
VOTER_IP_SALT=${carried("VOTER_IP_SALT")}
VOTER_COOKIE_SECRET=${carried("VOTER_COOKIE_SECRET")}

# Optional. Without a Resend key, verification codes print to this terminal
# instead of being emailed — enough to test the whole voting flow.
RESEND_API_KEY=
RESEND_FROM="OPEN DECKS <vote@opendecksdenver.com>"

# Optional. Turnstile is skipped entirely when these are unset.
NEXT_PUBLIC_TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=

NEXT_PUBLIC_SITE_URL=http://localhost:3000
`;

writeFileSync(ENV, env, { mode: 0o600 });
console.log(green("\n  ✓ .env.local written"));

console.log(dim("\n  Applying the database schema…\n"));
const applied = spawnSync("bash", [join(ROOT, "supabase", "apply.sh"), dbUrl], {
  stdio: "inherit",
});

if (applied.status !== 0) {
  console.log(red("\n  The schema didn't apply."));
  console.log(
    dim(
      "  Your keys are saved, so you don't need to redo those.\n" +
        "  The most common cause is a wrong database password in the connection string.\n" +
        "  Fix it and run `npm run setup` again, or paste the error to Claude.\n",
    ),
  );
  process.exit(1);
}

console.log(green("\n  ✓ Database ready"));
console.log(bold("\n  Next:"));
console.log("    1. npm run dev");
console.log("    2. Open http://localhost:3000/admin/sign-in and sign in with your email");
console.log("    3. Tell Claude you're signed in — it'll grant you admin access\n");
