import { z } from "zod";
import { MAX_SEATS_PER_BOOKING } from "@/lib/constants";
import { normalizeIndianPhone } from "@/lib/phone";

export const HoldInput = z.object({
  // Guests don't pick seats; the server auto-assigns them. `passes` says how many of each tier
  // (e.g. 2 Silver + 1 Regular); without it, all `seatCount` seats come from the default tier.
  seatCount: z.number().int().min(1).max(MAX_SEATS_PER_BOOKING),
  passes: z
    .array(z.object({ tierId: z.uuid(), count: z.number().int().min(1).max(MAX_SEATS_PER_BOOKING) }))
    .min(1)
    .max(10)
    .optional(),
  name: z.string().trim().min(2).max(80),
  email: z.string().email(),
  phone: z
    .string()
    .refine((p) => normalizeIndianPhone(p) !== null, "Invalid Indian mobile number")
    .transform((p) => normalizeIndianPhone(p)!),
  discountCode: z.string().trim().max(40).optional(),
  turnstileToken: z.string(),
}).superRefine((v, ctx) => {
  if (!v.passes) return;
  if (new Set(v.passes.map((p) => p.tierId)).size !== v.passes.length) {
    ctx.addIssue({ code: "custom", path: ["passes"], message: "Each pass may appear only once" });
  }
  if (v.passes.reduce((n, p) => n + p.count, 0) !== v.seatCount) {
    ctx.addIssue({ code: "custom", path: ["passes"], message: "Pass counts must add up to seatCount" });
  }
});

export type HoldInputT = z.infer<typeof HoldInput>;
