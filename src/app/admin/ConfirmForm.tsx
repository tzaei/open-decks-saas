"use client";

export function ConfirmForm({
  message,
  children,
  action,
  className,
}: {
  message: string;
  children: React.ReactNode;
  action: (formData: FormData) => void;
  className?: string;
}) {
  return (
    <form
      action={action}
      className={className}
      onSubmit={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </form>
  );
}
