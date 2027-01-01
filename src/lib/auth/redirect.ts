import type { Role } from "@/lib/types";

/** Only to work out an address. It stands for our own site, and nothing is ever sent to it. */
const OUR_SITE = "https://our-site.invalid";

/**
 * The ?next= path if it stays on our site, otherwise null.
 * Without this check, a link like /sign-in?next=//evil.com could send people to a fake site
 * right after they sign in (an "open redirect").
 *
 * We read the address the way a browser does, and then check and give back that result, never the raw
 * text. Raw text can hide where it goes: in "/admin/..//evil.com" the ".." means "one folder up", so
 * "//evil.com" is left, which is another website. "/\evil.com" and a hidden tab do the same.
 */
function sameSitePath(next: string | null): string | null {
  if (!next?.startsWith("/")) return null;
  let url: URL;
  try {
    url = new URL(next, OUR_SITE);
  } catch {
    return null; // not an address at all
  }
  if (url.origin !== OUR_SITE || url.pathname.startsWith("//")) return null;
  return url.pathname + url.search + url.hash;
}

/** Where to go after signing in. Admins stay in the console; citizens never go into it. */
export function destinationFor(role: Role, next: string | null) {
  const safe = sameSitePath(next);
  if (role === "admin") return safe?.startsWith("/admin") ? safe : "/admin";
  return safe && !safe.startsWith("/admin") ? safe : "/";
}

/**
 * Where to go right after the password. An admin must still type the 6-digit code. That step takes the
 * page along, so a link in an email opens the right report in the end.
 */
export function afterPassword(role: Role, next: string | null) {
  const page = destinationFor(role, next);
  if (role !== "admin") return page;
  return page === "/admin" ? "/two-factor" : `/two-factor?next=${encodeURIComponent(page)}`;
}
