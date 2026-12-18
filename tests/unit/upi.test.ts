import { expect, test } from "vitest";
import { BANK_QR, bankQrWithAmount, isValidUtr, UPI_PAYEE, upiAppLink, upiPayLink } from "@/lib/upi";

const link = upiPayLink({ amountPaise: 60000, publicCode: "N2CF7G" });

/** Reads an EMVCo QR's tag/length/value fields. */
function fields(qr: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < qr.length; ) {
    const n = Number(qr.slice(i + 2, i + 4));
    out[qr.slice(i, i + 2)] = qr.slice(i + 4, i + 4 + n);
    i += 4 + n;
  }
  return out;
}

test("the QR is the bank's business QR with only the amount and checksum changed", () => {
  const { "63": oldCrc, ...bank } = fields(BANK_QR);
  const { "63": crc, "54": amount, ...rest } = fields(bankQrWithAmount(60000));
  expect(oldCrc).toBe("5434");
  expect(amount).toBe("600.00");
  expect(rest).toEqual(bank);
  expect(bank["26"]).toContain(UPI_PAYEE.vpa);
  expect(UPI_PAYEE.name.startsWith(bank["59"])).toBe(true);
  expect(bank["59"]).toBe("CHRISTOS MARTHOMA YUVAJ");
  expect(bank["52"]).toBe(UPI_PAYEE.mcc);
  expect(crc).toBe("757D");
});

test("the button link pays the business account, with or without the amount", () => {
  expect(link).toBe("upi://pay?pa=WL0508540A0040589%40unionbank&pn=CHRISTOS%20MARTHOMA%20YUVAJANA%20SAKHYAM&mc=8661&am=600.00&cu=INR&tn=ONE26%20N2CF7G");
  expect(upiPayLink({ amountPaise: null, publicCode: "N2CF7G" })).toBe(
    "upi://pay?pa=WL0508540A0040589%40unionbank&pn=CHRISTOS%20MARTHOMA%20YUVAJANA%20SAKHYAM&mc=8661&cu=INR&tn=ONE26%20N2CF7G");
});

test("Android app links are intents naming the app's package, so WhatsApp can't take them", () => {
  const q = link.slice("upi://pay?".length);
  expect(upiAppLink("gpay", link, "android")).toBe(`intent://pay?${q}#Intent;scheme=upi;package=com.google.android.apps.nbu.paisa.user;end`);
  expect(upiAppLink("phonepe", link, "android")).toContain(";package=com.phonepe.app;end");
  expect(upiAppLink("paytm", link, "android")).toContain(";package=net.one97.paytm;end");
});

test("iPhone app links use each app's own scheme with the same payment details", () => {
  const q = link.slice("upi://pay?".length);
  expect(upiAppLink("gpay", link, "ios")).toBe(`gpay://upi/pay?${q}`);
  expect(upiAppLink("phonepe", link, "ios")).toBe(`phonepe://pay?${q}`);
  expect(upiAppLink("paytm", link, "ios")).toBe(`paytmmp://pay?${q}`);
});

test("UTRs are 12 digits; spaces and dashes are ignored", () => {
  expect(isValidUtr("4123 4567-8901")).toBe(true);
  expect(isValidUtr("41234567890")).toBe(false);
  expect(isValidUtr("T2312345678901")).toBe(false);
});
