import { CONTACT } from "@/lib/event";

/** Shown instead of a page that could not be loaded, most likely because the database is unreachable. */
export function ServiceProblem({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-6 py-16">
      <div className="o26-card flex flex-col gap-4 p-6 sm:p-8" role="alert">
        <h1 className="font-display m-0 text-3xl font-semibold leading-tight">We can&apos;t load this page right now</h1>
        <p className="m-0">Please try again in a few minutes.</p>
        <p className="m-0">
          <strong>Already paid?</strong>{" "}
          <span>
            Please don&apos;t pay again. Keep your UTR number and enter it on your booking page once the site is back, or
            call us on <a href={`tel:${CONTACT.phone}`} className="whitespace-nowrap underline">{CONTACT.phoneDisplay}</a>.
          </span>
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn-primary" onClick={onRetry}>Try again</button>
          {/* A full page load on purpose: this must work even if the app itself is broken. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className="btn-ghost">Go to the home page</a>
        </div>
      </div>
    </main>
  );
}
