/**
 * Manual UPI payments: guests pay the organiser's bank account directly by UPI, type in the UPI
 * reference (UTR) their app shows, and an admin checks the bank statement and approves or rejects.
 * Safe to import from client components (no secrets here: a UPI ID is printed on the bank's QR).
 */
export const UPI_PAYEE = {
  /** The UPI ID printed on the Union Bank of India business QR. */
  vpa: "WL0508540A0040589@unionbank",
  /** As printed on the QR. The QR itself carries the first 23 letters (tag 59 allows no more). */
  name: "CHRISTOS MARTHOMA YUVAJANA SAKHYAM",
  /** Merchant category code the bank registered (tag 52 of the QR). */
  mcc: "8661",
  bank: "Union Bank of India",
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
 * The exact content of the bank's business QR (BharatQR / EMVCo format: 2-digit tag, 2-digit length,
 * value). It carries no amount. Tag 63 at the end is a checksum, not a bank signature, so an amount
 * may be added as long as the checksum is recalculated.
 */
export const BANK_QR =
  "000201010211021640722900007907920415520210000079079061661001100007907930826UBIN053854038540201001043926450010A0000005240127WL0508540A0040589@unionbank27260010A00000052401083618139A5204866153033565802IN5923CHRISTOS MARTHOMA YUVAJ6009ERNAKULAM6106682030621207083618139A63045434";

/** CRC-16/CCITT-FALSE, the checksum EMVCo QR codes end with. */
function crc16(text: string): string {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

const rupees = (amountPaise: number) => (amountPaise / 100).toFixed(2);

/** The bank's QR with the total added (tag 54, which goes right after the currency, tag 53). */
export function bankQrWithAmount(amountPaise: number): string {
  const amount = rupees(amountPaise);
  const currency = "5303356";
  const at = BANK_QR.indexOf(currency) + currency.length;
  const field = `54${String(amount.length).padStart(2, "0")}${amount}`;
  const body = BANK_QR.slice(0, at) + field + BANK_QR.slice(at, -4); // keeps "6304", drops the old checksum
  return body + crc16(body);
}

/**
 * A `upi://pay` link to the business account for the "pay on this phone" buttons. With an amount it
 * opens the app ready to pay; without one the guest types the total (the pay panel's fallback).
 */
export function upiPayLink(p: { amountPaise: number | null; publicCode: string }): string {
  const params = new URLSearchParams({ pa: UPI_PAYEE.vpa, pn: UPI_PAYEE.name, mc: UPI_PAYEE.mcc });
  if (p.amountPaise !== null) params.set("am", rupees(p.amountPaise));
  params.set("cu", "INR");
  params.set("tn", `ONE26 ${p.publicCode}`);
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
 * A link that opens one particular UPI app with the payee filled in. A bare `upi://pay` link goes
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
