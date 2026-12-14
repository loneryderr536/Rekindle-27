/** True once an unpaid booking's hold time is over, even if the cleanup job has not marked it expired yet. */
export function holdLapsed(b: { status: string; holdExpiresAt: Date }, now: Date): boolean {
  return b.status === "pending" && b.holdExpiresAt.getTime() <= now.getTime();
}

/** What a guest under review is told about their seats. Promises them only if every seat is held. */
export function verifyingSeatText(seatsHeld: number, seatCount: number): string {
  return seatsHeld >= seatCount
    ? "Your seats are reserved meanwhile."
    : "Your hold ran out before we got your payment details, so your seats are not guaranteed. If there are none left, our team will contact you about a refund.";
}
