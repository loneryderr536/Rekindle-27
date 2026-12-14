CREATE TABLE "booking_backups" (
	"booking_id" uuid PRIMARY KEY NOT NULL,
	"row_hash" text NOT NULL,
	"backed_up_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "booking_backups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "booking_backups" ADD CONSTRAINT "booking_backups_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;