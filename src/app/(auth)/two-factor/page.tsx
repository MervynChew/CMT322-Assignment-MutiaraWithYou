import type { Metadata } from "next";
import { Suspense } from "react";
import { TwoFactorForm } from "@/components/modules/auth/two-factor-form";
import { TwoFactorGate, TwoFactorLoading } from "@/components/modules/auth/two-factor-gate";

// The gate checks the login on the server (it reads cookies), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Two-step sign-in" };

/** An admin who signed in with their password types the 6-digit code from their app here. */
export default function TwoFactorPage() {
  return (
    <Suspense fallback={<TwoFactorLoading />}>
      <TwoFactorGate step="enter-code">
        <TwoFactorForm />
      </TwoFactorGate>
    </Suspense>
  );
}
