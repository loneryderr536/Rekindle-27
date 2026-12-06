/**
 * Manual UPI payments: guests pay the organiser's bank account directly by UPI, type in the UPI
 * reference (UTR) their app shows, and an admin checks the bank statement and approves or rejects.
 * Safe to import from client components (no secrets here: a UPI ID is printed on the bank's QR).
 */
export const UPI_PAYEE = {
  /** The UPI ID printed on the Union Bank of India QR. */
  vpa: "QR918921173299-0439@unionbankofindia",
  name: "CHRISTOS MARTHOMA YUVAJANA SAKHYAM, KAKKANAD",
  bank: "Union Bank of India",
  /** The bank's own static QR (no amount in it), shown as a fallback. */
  staticQrSrc: "/payment/union-bank-upi-qr.jpg",
} as const;

/** How long a manual-UPI hold lasts before the guest submits their UTR (UPI apps need longer than a card popup). */
export const UPI_HOLD_MINUTES = 30;

/** What we promise guests: an admin checks the bank and decides within this many hours. */
export const VERIFY_WITHIN_HOURS = 24;

/** UPI reference numbers (UTR / RRN) are 12 digits in every UPI app. */
const UTR_PATTERN = /^\d{12}$/;

/** Strips spaces and dashes people paste in, e.g. "4123 5678 9012" -> "412356789012". */
export function normalizeUtr(raw: string): string {
  return raw.replace(/[\s-]/g, "");
}

export function isValidUtr(raw: string): boolean {
  return UTR_PATTERN.test(normalizeUtr(raw));
}

/**
 * A `upi://pay` link with the amount and booking code filled in. Encoded in a QR (or tapped on a
 * phone) it opens any UPI app with everything pre-filled, so the guest cannot pay the wrong amount
 * and the booking code shows up in the bank statement's remarks.
 */
export function upiPayLink(p: { amountPaise: number; publicCode: string }): string {
  const params = new URLSearchParams({
    pa: UPI_PAYEE.vpa,
    pn: UPI_PAYEE.name,
    am: (p.amountPaise / 100).toFixed(2),
    cu: "INR",
    tn: `ONE26 ${p.publicCode}`,
  });
  // URLSearchParams writes spaces as "+", which some UPI apps show literally; %20 is read by all.
  return `upi://pay?${params.toString().replace(/\+/g, "%20")}`;
}

export type UpiApp = "gpay" | "phonepe" | "paytm";

/** Android package and iPhone URL scheme of each app we offer a direct button for. */
const UPI_APPS: Record<UpiApp, { label: string; android: string; ios: string }> = {
  gpay: { label: "GPay", android: "com.google.android.apps.nbu.paisa.user", ios: "gpay://upi/pay" },
  phonepe: { label: "PhonePe", android: "com.phonepe.app", ios: "phonepe://pay" },
  paytm: { label: "Paytm", android: "net.one97.paytm", ios: "paytmmp://pay" },
};

export const UPI_APP_ORDER: UpiApp[] = ["gpay", "phonepe", "paytm"];

export function upiAppLabel(app: UpiApp): string {
  return UPI_APPS[app].label;
}

/**
 * A link that opens one particular UPI app with the payment filled in. A bare `upi://pay` link goes
 * to whichever app the phone has as its UPI default, often WhatsApp; these name the app instead.
 * Android: an intent with the app's package (falls back to the Play Store if it isn't installed).
 * iPhone: the app's own URL scheme.
 */
export function upiAppLink(app: UpiApp, upiLink: string, platform: "android" | "ios"): string {
  const query = upiLink.slice(upiLink.indexOf("?") + 1);
  const a = UPI_APPS[app];
  if (platform === "ios") return `${a.ios}?${query}`;
  return `intent://pay?${query}#Intent;scheme=upi;package=${a.android};end`;
}
