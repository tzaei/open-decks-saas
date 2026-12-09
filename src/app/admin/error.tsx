"use client";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-5 py-16 text-center"
    >
      <p className="text-sm text-gold font-medium">
        Something went wrong
      </p>
      <h1 className="mt-3 text-[length:var(--text-title)]">
        That didn&apos;t work
      </h1>
      <p className="mt-4 max-w-prose leading-relaxed text-bone-dim">
        {error.message || "An unexpected error occurred."}
      </p>
      <button
        onClick={reset}
        className="mt-8 inline-flex min-h-11 items-center rounded-full border border-bone/20 px-6 text-sm text-bone transition-colors hover:border-gold hover:text-gold font-medium"
      >
        Try again
      </button>
    </main>
  );
}
