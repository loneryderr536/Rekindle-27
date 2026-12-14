"use client";

import { ServiceProblem } from "@/components/ServiceProblem";

/** Any page that fails to load. The cause is logged on the server; Next.js hides it from the browser. */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div id="o26-root" className="flex flex-1 flex-col">
      <div className="o26-glass" aria-hidden="true" />
      <ServiceProblem onRetry={retry} />
    </div>
  );
}
