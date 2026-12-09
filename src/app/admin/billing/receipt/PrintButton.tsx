"use client";

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex min-h-11 items-center rounded-full bg-acid px-5 text-sm font-bold text-basement hover:opacity-90"
    >
      Print or save as PDF
    </button>
  );
}
