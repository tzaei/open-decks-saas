/**
 * Shown the instant a profile is tapped, while the page is fetched: the neon
 * ring warming up where the photo will be, so the tap feels answered at once.
 */
export default function Loading() {
  return (
    <div className="s2 flex flex-1 flex-col items-center px-6 pt-24 text-center" aria-busy="true" aria-live="polite">
      <div className="neon-ring aspect-square w-[min(68vw,18rem)] animate-pulse rounded-full opacity-70" />
      <div className="mt-8 h-10 w-56 animate-pulse rounded-full bg-bone/10" />
      <div className="mt-4 h-4 w-40 animate-pulse rounded-full bg-bone/10" />
      <span className="sr-only">Loading the profile…</span>
    </div>
  );
}
