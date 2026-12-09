"use client";

import { useActionState, useState } from "react";

import { saveMainAdmin, sendTodoTest } from "./actions";

/** The main admin's email, and whether they get the to-do emails. */
export function MainAdminForm({ email, on }: { email: string; on: boolean }) {
  const [value, setValue] = useState(email);
  const [saved, save, saving] = useActionState(saveMainAdmin, null);
  const [tested, test, testing] = useActionState(sendTodoTest, null);
  const result = tested ?? saved;

  return (
    <form action={save} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-bone">Main admin&apos;s email</span>
        <input
          name="email"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="name@taverndenver.com"
          className="min-h-12 rounded-lg border border-bone/15 bg-basement px-4 text-base text-bone outline-none focus:border-haze"
        />
      </label>
      <label className="flex min-h-11 items-center gap-3 text-[0.9375rem] text-bone">
        <input type="checkbox" name="reminders" defaultChecked={on} className="h-5 w-5 accent-haze" />
        Email them each morning, and when something needs doing
      </label>
      <p className="text-sm leading-snug text-bone-dim">
        A morning email every day from 9 AM (what needs doing, yesterday&apos;s numbers, today&apos;s plan), plus one
        straight away whenever a new job shows up on Home&apos;s to-do list.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-11 items-center rounded-full bg-haze px-6 text-sm font-bold text-basement disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          type="submit"
          formAction={test}
          disabled={testing || !value.trim()}
          className="inline-flex min-h-11 items-center rounded-full border border-bone/25 px-5 text-sm font-semibold text-bone disabled:opacity-50"
        >
          {testing ? "Sending…" : "Send them a test"}
        </button>
      </div>
      {result && (
        <p role="status" className={`text-sm ${result.ok ? "text-acid" : "text-gold"}`}>
          {result.message}
        </p>
      )}
    </form>
  );
}
