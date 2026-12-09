import { SignInForm } from "./SignInForm";

export const metadata = { title: "Admin sign in", robots: { index: false } };

export default function AdminSignInPage() {
  return (
    <main id="main" className="mx-auto w-full max-w-sm flex-1 px-5 py-24">
      <p className="text-sm font-semibold text-gold">Admin</p>
      <h1 className="mt-2 text-[length:var(--text-title)]">Sign in</h1>
      <p className="mt-4 text-sm leading-relaxed text-bone-dim">
        Staff only. Accounts are created by an existing admin, signing in with
        any other address won&apos;t open the panel.
      </p>
      <SignInForm />
    </main>
  );
}
