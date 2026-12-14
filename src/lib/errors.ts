import { ZodError } from "zod";
import { isDatabaseDown } from "@/db/isDatabaseDown";

export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number = 400,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

/** Converts any thrown value into a JSON `{ error: { code, message, details? } }` Response. */
export function jsonError(e: unknown): Response {
  if (e instanceof AppError) {
    const error = { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) };
    return Response.json({ error }, { status: e.status });
  }
  if (e instanceof ZodError) {
    const message = e.issues
      .map((i) => (i.path.length > 0 ? `${i.path.join(".")}: ${i.message}` : i.message))
      .join("; ");
    return Response.json({ error: { code: "VALIDATION", message } }, { status: 400 });
  }
  console.error(e);
  if (isDatabaseDown(e)) {
    const message =
      "We can't reach our booking system right now. Please try again in a few minutes. If you have already paid, please don't pay again.";
    return Response.json({ error: { code: "SERVICE_UNAVAILABLE", message } }, { status: 503 });
  }
  return Response.json(
    { error: { code: "internal_error", message: "Something went wrong" } },
    { status: 500 },
  );
}
