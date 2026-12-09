import Link from "next/link";

import { closedWords, signupsStatus } from "@/lib/signups-state";

/**
 * "Enter the draw", or, while the hat is closed, a plain line saying so
 * (after the season's last Open Decks night: see you next season). One
 * component so no page keeps a live button to a closed form.
 */
export async function EnterDrawButton({
  className,
  closedClassName = "",
}: {
  className: string;
  /** Spacing for the closed line, where the button carried its own margin. */
  closedClassName?: string;
}) {
  const status = await signupsStatus();
  if (status.open) {
    return (
      <Link href="/signup" className={className}>
        Enter the draw
      </Link>
    );
  }
  return (
    <p className={`text-center text-sm font-semibold uppercase tracking-[0.2em] text-bone-dim ${closedClassName}`}>
      {closedWords(status).short}
    </p>
  );
}
