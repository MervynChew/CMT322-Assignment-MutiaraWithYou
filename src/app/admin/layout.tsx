import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminRestricted, AdminShell, ConsoleLoading } from "@/components/modules/gov/admin-shell";
import { getViewer } from "@/lib/data/viewer";

// The admin pages wait for a check on the server that reads the login cookies. A request
// read can't be prerendered, so opt this section out of instant-navigation validation.
export const instant = false;

export const metadata: Metadata = {
  title: { default: "Ops Console", template: "%s · Ops Console" },
};

/**
 * Runs on the server for every /admin page. It reads the role from our database (through
 * getViewer), so a citizen who changes the screen state in the browser still gets nothing.
 * This hides the pages; each Server Action that changes data must still check the role itself.
 */
async function AdminGate({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (viewer.role !== "admin") return <AdminRestricted citizen={viewer.role === "public"} />;
  return <AdminShell>{children}</AdminShell>;
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    // getViewer reads cookies, so it must wait inside Suspense. The spinner shows meanwhile.
    <Suspense fallback={<ConsoleLoading />}>
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}
