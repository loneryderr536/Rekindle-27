import { expect, test } from "vitest";
import { isValidUtr, upiAppLink, upiPayLink } from "@/lib/upi";

const link = upiPayLink({ amountPaise: 80000, publicCode: "N2CF7G" });

test("upiPayLink fills in payee, amount and booking code", () => {
  expect(link).toBe(
    "upi://pay?pa=QR918921173299-0439%40unionbankofindia&pn=CHRISTOS%20MARTHOMA%20YUVAJANA%20SAKHYAM%2C%20KAKKANAD&am=800.00&cu=INR&tn=ONE26%20N2CF7G",
  );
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
