import { expect, test } from "vitest";
import { isValidUtr, UPI_PAY_LINK as link, UPI_PAYEE, upiAmountLink, upiAppLink } from "@/lib/upi";

test("the pay link is the bank's signed QR content, untouched (any change, even an amount, breaks `sign`)", () => {
  expect(link).toBe(
    "upi://pay?pa=QR918921173299-0439@unionbankofindia&pn=CHRISTOS%20MARTHOMA%20YUVAJANA%20SAKHYAM,%20KAKKANAD&cu=INR&tr=FINACLE_QRCODE&mc=0000&mode=02&purpose=00&sign=MEYCIQCTuZSRdbhp15qKlEgLhYYmJAQt8k3xb9mU0ButhpdQXAIhAJHqH2fAdgjPCUZ7l1Awng0Cl8G5fr/qqyukTkujcuMW",
  );
  expect(link).toContain(`pa=${UPI_PAYEE.vpa}&`);
});

test("the button link fills in payee, amount and booking code, and never claims the bank's signature", () => {
  expect(upiAmountLink({ amountPaise: 60000, publicCode: "N2CF7G" })).toBe(
    "upi://pay?pa=QR918921173299-0439%40unionbankofindia&pn=CHRISTOS%20MARTHOMA%20YUVAJANA%20SAKHYAM%2C%20KAKKANAD&am=600.00&cu=INR&tn=ONE26%20N2CF7G",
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
