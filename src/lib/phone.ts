/**
 * Malaysian mobile numbers. We keep a phone only for WhatsApp and SMS alerts, so landlines
 * (03-, 04-, ...) are refused: they cannot get either.
 *
 * People type numbers in many ways ("012-345 6789", "+60 12-345 6789", "6012 3456789").
 * We count only the digits, check them, and save one standard form, "+60123456789"
 * (the international format that WhatsApp and SMS services need).
 * On screen we show it as "+6012-345 6789".
 */

/** After the country code: "1", then 8 or 9 digits (most mobiles have 10 digits locally, 011 has 11). */
const MOBILE = /^1\d{8,9}$/;

/** The standard form "+60123456789", or null when this is not a Malaysian mobile number. */
export function toMalaysianMobile(typed: string): string | null {
  const text = typed.trim();
  // Only digits, spaces and dashes, with at most one "+" at the start.
  if (!/^\+?[\d\s-]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, "");

  let rest: string;
  if (digits.startsWith("60")) rest = digits.slice(2).replace(/^0/, ""); // "+60 012..." is a common slip
  else if (text.startsWith("+")) return null; // "+" with another country code
  else if (digits.startsWith("0")) rest = digits.slice(1);
  else return null;

  return MOBILE.test(rest) ? `+60${rest}` : null;
}

/** "+60123456788" is shown as "+6012-345 6788", and "+601123456789" as "+6011-2345 6789". */
export function formatPhone(phone: string): string {
  const match = /^\+60(1\d)(\d{3,4})(\d{4})$/.exec(toMalaysianMobile(phone) ?? "");
  return match ? `+60${match[1]}-${match[2]} ${match[3]}` : phone;
}
