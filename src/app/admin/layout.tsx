import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminOnly } from "@/components/modules/gov/admin-only";
import { AdminShell, ConsoleLoading } from "@/components/modules/gov/admin-shell";

// The admin pages wait for a check on the server that reads the login cookies. A request
// read can't be prerendered, so opt this section out of instant-navigation validation.
export const instant = false;

export const metadata: Metadata = {
  title: { default: "Ops Console", template: "%s · Ops Console" },
};

/**
 * Runs on the server for every /admin page. <AdminOnly> asks Supabase Auth who this is and
 * reads the role from our database, so a citizen who changes the screen state in the browser,
 * or someone with a login cookie copied before sign-out, gets "Restricted area".
 * This only decides the frame. Each page wraps itself in <AdminOnly> too, and every admin
 * data function and Server Action must start with requireAdmin().
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    // The check reads cookies, so it must wait inside Suspense. The spinner shows meanwhile.
    <Suspense fallback={<ConsoleLoading />}>
      <AdminOnly>
        <AdminShell>{children}</AdminShell>
      </AdminOnly>
    </Suspense>
  );
}
