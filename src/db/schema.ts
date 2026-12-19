import { sql } from "drizzle-orm";
import {
  boolean, check, doublePrecision, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

export const seatStatus = pgEnum("seat_status", ["available", "held", "sold", "blocked"]);
export const bookingStatus = pgEnum("booking_status", ["pending", "paid", "expired", "comp", "refund_due", "refunded", "cancelled", "verifying", "rejected"]);
export const adminRole = pgEnum("admin_role", ["admin", "scanner"]);
export const outboxKind = pgEnum("outbox_kind", ["tickets", "refund_notice", "cancellation", "payment_rejected", "admin_payment_review"]);
export const outboxStatus = pgEnum("outbox_status", ["pending", "sent", "failed"]);

// Every table has row level security on and no policies: Supabase exposes the public schema to anyone with
// the (public) publishable key, so this is what keeps bookings private. The app connects as the owner,
// which RLS does not restrict. Add `.enableRLS()` to any new table.
const id = () => uuid("id").primaryKey().defaultRandom();
const tstz = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => tstz("created_at").notNull().defaultNow();

export const tiers = pgTable(
  "tiers",
  {
    id: id(),
    name: text("name").notNull().unique(),
    pricePaise: integer("price_paise").notNull(),
    color: text("color").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [check("tiers_price_paise_positive", sql`${t.pricePaise} > 0`)],
).enableRLS();

export const bookings = pgTable(
  "bookings",
  {
    id: id(),
    publicCode: text("public_code").notNull().unique(),
    accessToken: text("access_token").notNull().unique(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    clientIp: text("client_ip"),
    /** Supabase user who booked; null on bookings made before guest sign-in existed. */
    guestUserId: uuid("guest_user_id"),
    status: bookingStatus("status").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    /** Seat total before any discount; null on bookings made before discount codes existed. */
    subtotalPaise: integer("subtotal_paise"),
    discountPaise: integer("discount_paise").notNull().default(0),
    discountCode: text("discount_code"),
    seatCount: integer("seat_count").notNull(),
    razorpayOrderId: text("razorpay_order_id").unique(),
    razorpayPaymentId: text("razorpay_payment_id").unique(),
    refundAmountPaise: integer("refund_amount_paise"),
    /** Manual UPI: the 12-digit UPI reference (UTR) the guest typed after paying. Unique (outside rejected bookings) so one payment cannot pay twice. */
    upiRef: text("upi_ref"),
    /** Manual UPI: when the guest submitted their UTR (status became `verifying`). */
    paymentSubmittedAt: tstz("payment_submitted_at"),
    /** Manual UPI: when, and by which admin, the payment was approved or rejected. */
    verifiedAt: tstz("verified_at"),
    verifiedBy: uuid("verified_by"),
    /** Manual UPI: shown to the guest when the payment was not received. */
    rejectionReason: text("rejection_reason"),
    holdExpiresAt: tstz("hold_expires_at").notNull(),
    paidAt: tstz("paid_at"),
    createdAt: createdAt(),
  },
  (t) => [
    check("bookings_amount_paise_nonneg", sql`${t.amountPaise} >= 0`),
    check("bookings_refund_amount_paise_nonneg", sql`${t.refundAmountPaise} >= 0`),
    check("bookings_discount_paise_nonneg", sql`${t.discountPaise} >= 0`),
    index("bookings_discount_code_idx").on(t.discountCode),
    index("bookings_lower_email_idx").on(sql`lower(trim(${t.email}))`),
    index("bookings_status_submitted_idx").on(t.status, t.paymentSubmittedAt),
    // Rejected bookings always carry a reason, so this skips them without naming the new enum value.
    uniqueIndex("bookings_upi_ref_active_uq").on(t.upiRef).where(sql`${t.rejectionReason} IS NULL`),
  ],
).enableRLS();

export const discountCodes = pgTable(
  "discount_codes",
  {
    id: id(),
    /** Normalised: upper-case letters and digits only, e.g. "REKINDLE10". */
    code: text("code").notNull().unique(),
    percent: integer("percent").notNull(),
    active: boolean("active").notNull().default(true),
    maxUses: integer("max_uses"),
    expiresAt: tstz("expires_at"),
    createdAt: createdAt(),
  },
  (t) => [
    // Below 100: Razorpay cannot create a zero-amount order.
    check("discount_codes_percent_range", sql`${t.percent} BETWEEN 1 AND 99`),
    check("discount_codes_max_uses_positive", sql`${t.maxUses} IS NULL OR ${t.maxUses} > 0`),
  ],
).enableRLS();

export const seats = pgTable(
  "seats",
  {
    id: id(),
    label: text("label").notNull().unique(),
    section: text("section").notNull(),
    row: text("row").notNull(),
    number: integer("number").notNull(),
    x: doublePrecision("x").notNull(),
    y: doublePrecision("y").notNull(),
    tierId: uuid("tier_id").notNull().references(() => tiers.id),
    status: seatStatus("status").notNull().default("available"),
    bookingId: uuid("booking_id").references(() => bookings.id),
    heldUntil: tstz("held_until"),
    version: integer("version").notNull().default(0),
  },
  (t) => [
    index("seats_status_held_until_idx").on(t.status, t.heldUntil),
    index("seats_section_row_number_idx").on(t.section, t.row, t.number),
  ],
).enableRLS();

export const bookingItems = pgTable(
  "booking_items",
  {
    id: id(),
    bookingId: uuid("booking_id").notNull().references(() => bookings.id),
    seatId: uuid("seat_id").notNull().references(() => seats.id),
    tierName: text("tier_name").notNull(),
    pricePaise: integer("price_paise").notNull(),
  },
  (t) => [
    check("booking_items_price_paise_nonneg", sql`${t.pricePaise} >= 0`),
    index("booking_items_booking_id_idx").on(t.bookingId),
  ],
).enableRLS();

export const adminUsers = pgTable("admin_users", {
  id: id(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: adminRole("role").notNull(),
  createdAt: createdAt(),
}).enableRLS();

export const tickets = pgTable(
  "tickets",
  {
    id: id(),
    bookingId: uuid("booking_id").notNull().references(() => bookings.id),
    seatId: uuid("seat_id").notNull().unique().references(() => seats.id),
    token: text("token").notNull().unique(),
    checkedInAt: tstz("checked_in_at"),
    checkedInBy: uuid("checked_in_by").references(() => adminUsers.id),
    gate: text("gate"),
  },
  (t) => [index("tickets_booking_id_idx").on(t.bookingId)],
).enableRLS();

export const adminSessions = pgTable("admin_sessions", {
  id: text("id").primaryKey(),
  adminUserId: uuid("admin_user_id").notNull().references(() => adminUsers.id),
  expiresAt: tstz("expires_at").notNull(),
}).enableRLS();

export const auditLog = pgTable("audit_log", {
  id: id(),
  adminUserId: uuid("admin_user_id").references(() => adminUsers.id),
  action: text("action").notNull(),
  details: jsonb("details"),
  createdAt: createdAt(),
}).enableRLS();

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: id(),
    bookingId: uuid("booking_id").notNull().references(() => bookings.id),
    kind: outboxKind("kind").notNull(),
    status: outboxStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    /** When the next try is due. While an email is being sent this is the end of that sender's claim. */
    nextAttemptAt: tstz("next_attempt_at").notNull().defaultNow(),
    createdAt: createdAt(),
    sentAt: tstz("sent_at"),
  },
  (t) => [index("email_outbox_booking_id_idx").on(t.bookingId)],
).enableRLS();

/** When each scheduled job last finished successfully, so admins can be warned if one stops. */
export const jobRuns = pgTable("job_runs", {
  name: text("name").primaryKey(),
  lastOkAt: tstz("last_ok_at").notNull(),
}).enableRLS();

/** What was last copied to the Google Sheet for each booking, so only changes are sent again. */
export const bookingBackups = pgTable("booking_backups", {
  bookingId: uuid("booking_id").primaryKey().references(() => bookings.id),
  rowHash: text("row_hash").notNull(),
  backedUpAt: tstz("backed_up_at").notNull(),
}).enableRLS();

export const webhookEvents = pgTable("webhook_events", {
  id: id(),
  razorpayEventId: text("razorpay_event_id").notNull().unique(),
  eventType: text("event_type").notNull(),
  payload: jsonb("payload").notNull(),
  receivedAt: tstz("received_at").notNull().defaultNow(),
}).enableRLS();

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: tstz("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
).enableRLS();

export type Tier = typeof tiers.$inferSelect;
export type Seat = typeof seats.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type Ticket = typeof tickets.$inferSelect;
export type AdminUser = typeof adminUsers.$inferSelect;
