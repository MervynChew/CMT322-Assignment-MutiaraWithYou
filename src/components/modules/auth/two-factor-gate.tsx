import { redirect } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { destinationFor } from "@/lib/auth/redirect";
import { getAdminCheck } from "@/lib/data/admin";

/**
 * Lets only an admin on this exact step see the form, checked on the server:
 * guests go to sign-in, citizens go home, an admin who already typed the code goes to the
 * console (or to the admin page in ?next=), and an admin on the other step goes there.
 * It reads cookies, so it must sit inside a <Suspense> boundary.
 */
export async function TwoFactorGate({
  step,
  searchParams,
  children,
}: {
  step: "setup-2fa" | "enter-code";
  searchParams?: PageProps<"/two-factor">["searchParams"];
  children: React.ReactNode;
}) {
  const { viewer, access } = await getAdminCheck();
  const next = (await searchParams)?.next;
  const page = destinationFor("admin", typeof next === "string" ? next : null);
  if (viewer.role === "guest") redirect(`/sign-in?next=${encodeURIComponent(page)}`);
  if (access === "not-admin") redirect("/");
  if (access === "ok") redirect(page);
  if (access !== step) redirect(access === "setup-2fa" ? "/two-factor/setup" : "/two-factor");
  return children;
}

export function TwoFactorLoading() {
  return (
    <div className="flex justify-center py-16">
      <LoaderCircle className="size-6 animate-spin text-blue-700" aria-label="Loading" />
    </div>
  );
}
