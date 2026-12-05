ALTER TYPE "public"."booking_status" ADD VALUE 'verifying';--> statement-breakpoint
ALTER TYPE "public"."booking_status" ADD VALUE 'rejected';--> statement-breakpoint
ALTER TYPE "public"."outbox_kind" ADD VALUE 'payment_rejected';--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "upi_ref" text;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "payment_submitted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "verified_by" uuid;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "rejection_reason" text;--> statement-breakpoint
CREATE INDEX "bookings_status_submitted_idx" ON "bookings" USING btree ("status","payment_submitted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_upi_ref_active_uq" ON "bookings" USING btree ("upi_ref") WHERE "bookings"."rejection_reason" IS NULL;