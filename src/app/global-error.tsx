"use client";

import { ServiceProblem } from "@/components/ServiceProblem";
import "./globals.css";

/** Last resort, when even the root layout fails. It replaces the layout, so it brings its own document. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "flex", flexDirection: "column", fontFamily: "system-ui, sans-serif" }}>
        <title>Rekindle tickets</title>
        <ServiceProblem onRetry={retry} />
      </body>
    </html>
  );
}
