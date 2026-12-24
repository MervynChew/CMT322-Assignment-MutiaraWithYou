import type { Metadata } from "next";
import { Suspense } from "react";
import { TwoFactorGate, TwoFactorLoading } from "@/components/modules/auth/two-factor-gate";
import { TwoFactorSetup } from "@/components/modules/auth/two-factor-setup";

// The gate checks the login on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Set up two-step sign-in" };

/** An admin without an authenticator app adds one here before they can open the console. */
export default function TwoFactorSetupPage() {
  return (
    <Suspense fallback={<TwoFactorLoading />}>
      <TwoFactorGate step="setup-2fa">
        <TwoFactorSetup />
      </TwoFactorGate>
    </Suspense>
  );
}
