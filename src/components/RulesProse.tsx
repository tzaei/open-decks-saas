/**
 * Editable prose, rendered as prose.
 *
 * A blank line starts a new paragraph and *asterisks* mark emphasis. That is
 * the whole vocabulary — the text is still never treated as HTML, so a stray
 * angle bracket typed into the admin panel stays a visible angle bracket.
 */
export function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/\n\s*\n/)
        .map((para) => para.trim())
        .filter(Boolean)
        .map((para, i) => (
          <p key={i}>
            {para.split("*").map((part, j) =>
              j % 2 === 1 ? <Strong key={j}>{part}</Strong> : part,
            )}
          </p>
        ))}
    </>
  );
}

export function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-12">
      <h2 className="text-[length:var(--text-title)]">{title}</h2>
      <div className="mt-4 flex flex-col gap-4 leading-relaxed text-bone-dim [&_p]:max-w-prose">
        {children}
      </div>
    </section>
  );
}

function Strong({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-bone">{children}</strong>;
}
