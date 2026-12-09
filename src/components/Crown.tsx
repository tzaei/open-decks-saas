/** The gold crown: three points and a band, as on the Season 1 winner's card. */
export function Crown({ className = "", width = 34 }: { className?: string; width?: number }) {
  return (
    <svg
      viewBox="0 0 64 36"
      width={width}
      height={Math.round((width * 36) / 64)}
      aria-hidden="true"
      className={`winner-crown shrink-0 ${className}`}
    >
      <path d="M4 32 L8 8 L22 22 L32 2 L42 22 L56 8 L60 32 Z" fill="#e7b857" />
      <rect x="4" y="30" width="56" height="5" rx="1.5" fill="#b88f38" />
      <circle cx="8" cy="8" r="3" fill="#f6d98f" />
      <circle cx="32" cy="3" r="3" fill="#f6d98f" />
      <circle cx="56" cy="8" r="3" fill="#f6d98f" />
    </svg>
  );
}
