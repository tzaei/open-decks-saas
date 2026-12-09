"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { Todo } from "@/lib/admin-todo";

/**
 * The to-do bar across the top of every admin page except Home (Home shows
 * the whole list). The most urgent job with its button, and how many more
 * there are, so whatever page someone is on, they can see what's left to do.
 */
export function TodoBar({ todos }: { todos: Todo[] }) {
  const path = usePathname();
  if (!todos.length || path === "/admin" || path.startsWith("/admin/sign-in")) return null;
  const first = todos[0]!;
  const more = todos.length - 1;
  const urgent = first.urgent;
  // Already on the page that does it: don't send them to where they are.
  const here = path === first.href.split("?")[0];

  return (
    <div
      role="status"
      className={`border-b px-4 py-2.5 sm:px-6 lg:px-8 ${
        urgent ? "border-gold/40 bg-gold/[0.12]" : "border-acid/30 bg-acid/[0.08]"
      }`}
    >
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-2">
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-basement ${
            urgent ? "bg-gold" : "bg-acid"
          }`}
        >
          To do{todos.length > 1 ? ` · ${todos.length}` : ""}
        </span>
        <span className="min-w-0 flex-1 basis-48 text-[0.9375rem] font-semibold leading-snug text-bone">
          {first.title}
        </span>
        <span className="flex shrink-0 items-center gap-3">
          {!here && (
            <Link
              href={first.href}
              className={`inline-flex min-h-10 items-center rounded-full px-4 text-sm font-bold text-basement ${
                urgent ? "bg-gold" : "bg-acid"
              }`}
            >
              {first.cta} →
            </Link>
          )}
          {more > 0 && (
            <Link href="/admin" className="text-sm text-bone underline decoration-bone/40 underline-offset-4">
              {more} more
            </Link>
          )}
        </span>
      </div>
    </div>
  );
}
