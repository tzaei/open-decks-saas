import Link from "next/link";
import { redirect } from "next/navigation";

import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { AdminPage, EmptyState, Panel, Pill } from "../Chrome";
import { BTN_QUIET } from "../ui";
import { ownerOnly } from "../OwnerOnly";
import { PillSubmit } from "../SubmitButton";
import { setMessageStatus } from "./actions";
import { ReplyBox } from "./ReplyBox";
import { ForwardForm } from "./ForwardForm";
import { readForwardList } from "@/lib/inbox-forward";
import { roleOf } from "@/lib/admin";
import { withVenueRoles } from "@/lib/venue-staff";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inbox", robots: { index: false } };

type Message = {
  id: string;
  name: string;
  email: string;
  topic: string;
  dj_name: string;
  body: string;
  status: string;
  replied_at: string | null;
  replied_by: string | null;
  reply_body: string | null;
  reply_subject: string | null;
  created_at: string;
};

const TOPIC: Record<string, string> = {
  question: "Question",
  edit: "Page edit",
  other: "Other",
  venue: "Venue enquiry",
};

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Messages from the public contact form, worked like a queue.
 *
 * Reply hands the address and subject to the composer — the same branded
 * send path as every campaign, so the answer a competitor gets looks like it
 * came from the competition rather than from somebody's personal mail.
 */
export default async function InboxPage() {
  if (!isSupabaseConfigured()) redirect("/admin");
  // Not signed in yet (a link from a forwarded email): sign in, then come back here.
  const blocked = await ownerOnly("/admin/inbox", "Inbox");
  if (blocked) return blocked;

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("contact_messages")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  const tableMissing = /contact_messages.*does not exist|schema cache/i.test(
    error?.message ?? "",
  );
  const [forwardTo, users] = await Promise.all([
    readForwardList(supabase),
    // The admin accounts, to pick who messages are forwarded to. A failed read
    // just leaves "Someone else" to type an address.
    (async () => {
      try {
        return await supabase.auth.admin.listUsers({ perPage: 1000 });
      } catch {
        return null;
      }
    })(),
  ]);
  const adminEmails = (await withVenueRoles(supabase, users?.data?.users ?? []))
    .filter((u) => u.email && (roleOf(u) === "admin" || roleOf(u) === "superadmin"))
    .map((u) => u.email!.toLowerCase())
    .sort();
  const all = (data ?? []) as Message[];
  const open = all.filter((m) => m.status === "new");
  const done = all.filter((m) => m.status !== "new");

  return (
    <AdminPage
      title="Inbox"
      intro="Messages from the contact form. Reply here, or press “No reply needed” if it doesn't need an answer. Either way it moves to Handled."
    >
      {tableMissing && (
        <Panel title="The inbox isn't switched on">
          <p className="text-sm leading-relaxed text-bone-dim">
            Migration{" "}
            <span className="font-mono text-bone">0013_contact_and_kits</span>{" "}hasn&apos;t
            been run in the Supabase SQL editor yet.
          </p>
        </Panel>
      )}

      {forwardTo.length > 0 ? (
        <>
          {/* Forwarding is on: messages are answered from email, so this page
              is a log. Only one that failed to forward waits here. */}
          {open.length > 0 && (
            <Panel
              title="Not forwarded"
              aside={<Pill tone="gold">{open.length}</Pill>}
              hint="These didn't reach your email, so answer them here."
              padded={false}
            >
              <ul className="divide-y divide-bone/10">
                {open.map((m) => (
                  <MessageRow key={m.id} m={m} />
                ))}
              </ul>
            </Panel>
          )}
          <Panel
            title="Message log"
            aside={<Pill>{done.length}</Pill>}
            hint="Newest first. Answer them from your email."
            padded={false}
          >
            {done.length === 0 ? (
              <EmptyState>No messages yet.</EmptyState>
            ) : (
              <ul className="divide-y divide-bone/10">
                {done.map((m) => (
                  <MessageRow key={m.id} m={m} readOnly />
                ))}
              </ul>
            )}
          </Panel>
        </>
      ) : (
        <>
          <Panel title="Waiting" aside={<Pill tone={open.length ? "gold" : "dim"}>{open.length}</Pill>} padded={false}>
            {open.length === 0 ? (
              <EmptyState>Nothing waiting.</EmptyState>
            ) : (
              <ul className="divide-y divide-bone/10">
                {open.map((m) => (
                  <MessageRow key={m.id} m={m} />
                ))}
              </ul>
            )}
          </Panel>

          {done.length > 0 && (
            <Panel title="Handled" aside={<Pill>{done.length}</Pill>} padded={false} collapsible>
              <ul className="divide-y divide-bone/10">
                {done.map((m) => (
                  <MessageRow key={m.id} m={m} />
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
      <Panel title="Forwarding settings" hint="Who gets each new message by email.">
        <ForwardForm current={forwardTo[0] ?? null} admins={adminEmails} />
      </Panel>
    </AdminPage>
  );
}

function MessageRow({ m, readOnly = false }: { m: Message; readOnly?: boolean }) {
  return (
    <li className="px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1 basis-48">
          <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="truncate text-base font-bold text-bone">
              {m.name || m.email}
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-sm font-medium ${
                m.topic === "edit"
                  ? "border-gold/45 bg-gold/[0.07] text-gold"
                  : m.topic === "venue"
                    ? "border-amber/50 bg-amber/[0.08] text-amber"
                    : "border-bone/25 text-bone-dim"
              }`}
            >
              {TOPIC[m.topic] ?? m.topic}
            </span>
            {m.dj_name &&
              (m.topic === "edit" ? (
                // A page edit is about one DJ's page: straight to them in DJs,
                // where the change is made.
                <Link
                  href={`/admin/djs?find=${encodeURIComponent(m.dj_name)}`}
                  className="inline-flex min-h-8 items-center gap-1 rounded-full border border-haze/40 bg-haze/[0.07] px-2 py-0.5 text-sm font-medium text-haze underline decoration-haze/40 underline-offset-2 hover:bg-haze/[0.14]"
                >
                  Edit {m.dj_name}&apos;s page <span aria-hidden>›</span>
                </Link>
              ) : (
                <span className="rounded-full border border-haze/40 bg-haze/[0.07] px-2 py-0.5 text-sm text-haze font-medium">
                  {m.dj_name}
                </span>
              ))}
          </span>
          <span className="mt-1 block break-words text-sm text-bone-dim">
            {m.email} · {when(m.created_at)}
            {m.status === "replied" && m.replied_by
              ? ` · replied by ${m.replied_by}`
              : m.status === "closed" && !m.replied_by?.startsWith("forwarded")
                ? " · no reply needed"
                : ""}
          </span>
          {m.status === "closed" && m.replied_by?.startsWith("forwarded") && (
            <span className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full bg-acid px-3 py-1 text-sm font-semibold text-basement shadow-[0_0_14px_var(--color-acid)]">
              <span aria-hidden>↪</span>
              <span className="break-words">
                Forwarded to {m.replied_by.replace(/^forwarded to\s*/i, "")}
              </span>
            </span>
          )}
        </span>
      </div>

      <p className="mt-2 whitespace-pre-wrap rounded-lg border border-bone/10 bg-basement px-3 py-2.5 text-[0.9375rem] leading-snug text-bone">
        {m.body}
      </p>

      {/* What was actually said back.
          The inbox used to show only that a message had been answered, which
          is no use to whoever picks the thread up next — or to the same person
          a week later. Older replies predate the stored copy, so the absence
          of one is explained rather than left blank. */}
      {m.status === "replied" && (
        <div className="mt-2 rounded-lg border-l-2 border-acid/50 bg-acid/[0.04] px-3 py-2.5">
          <p className="text-sm text-acid font-medium">
            Our reply
            {m.replied_by ? ` · ${m.replied_by}` : ""}
            {m.replied_at ? ` · ${when(m.replied_at)}` : ""}
          </p>
          {m.reply_body ? (
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-bone">
              {m.reply_body}
            </p>
          ) : (
            <p className="mt-2 text-sm leading-relaxed text-bone-dim">
              Sent before replies were kept, so the wording wasn&rsquo;t saved.
              Anything answered from here on is shown in full.
            </p>
          )}
        </div>
      )}

      {!readOnly && (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <ReplyBox id={m.id} to={m.email} name={m.name ?? ""} />

        {/* One way out besides replying: it needed no answer (or was
            answered some other way, by phone or in person). That is
            `closed`; `replied` is only ever set by sending a reply. */}
        {m.status === "new" ? (
          <form action={setMessageStatus}>
            <input type="hidden" name="id" value={m.id} />
            <input type="hidden" name="status" value="closed" />
            <PillSubmit className={BTN_QUIET}>
              No reply needed
            </PillSubmit>
          </form>
        ) : (
          <form action={setMessageStatus}>
            <input type="hidden" name="id" value={m.id} />
            <input type="hidden" name="status" value="new" />
            <PillSubmit className={BTN_QUIET}>
              Reopen
            </PillSubmit>
          </form>
        )}
      </div>
      )}
    </li>
  );
}
