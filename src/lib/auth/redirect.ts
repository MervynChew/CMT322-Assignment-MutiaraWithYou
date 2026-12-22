import type { Role } from "@/lib/types";

/**
 * The ?next= path if it stays on our site, otherwise null.
 * Without this check, a link like /sign-in?next=//evil.com could send people to a fake site
 * right after they sign in (an "open redirect").
 */
function sameSitePath(next: string | null): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return null;
  // Browsers read "/\" like "//", and they drop tabs and new lines, so "/\t/evil.com" becomes "//evil.com".
  const sneaky = [...next].some((ch) => ch === "\\" || ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);
  return sneaky ? null : next;
}

/** Where to go after signing in. Admins stay in the console; citizens never go into it. */
export function destinationFor(role: Role, next: string | null) {
  const safe = sameSitePath(next);
  if (role === "admin") return safe?.startsWith("/admin") ? safe : "/admin";
  return safe && !safe.startsWith("/admin") ? safe : "/";
}
