"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowRight, LoaderCircle, LogOut, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { verifyTwoFactorCode } from "@/lib/actions/two-factor";
import { destinationFor } from "@/lib/auth/redirect";
import { cn } from "@/lib/utils";
import { totpCodeSchema } from "@/lib/validation/two-factor";
import { FormAlert } from "./form-alert";
import { authInput } from "./password-fields";
import { useSignOut } from "./use-sign-out";

const OFFLINE = "We can't reach our server. Check your connection and try again.";

/** The 6-digit code field, shared by signing in and by the setup page. */
export function CodeField({ value, onChange, invalid }: { value: string; onChange: (value: string) => void; invalid: boolean }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="tf-code">6-digit code</Label>
      <Input
        id="tf-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="123456"
        aria-invalid={invalid}
        className={cn(authInput, "font-mono text-lg tracking-[0.3em]")}
      />
    </div>
  );
}

/** A way out for an admin who cannot finish this step now. */
export function TwoFactorSignOut() {
  const signOut = useSignOut();
  return (
    <Button type="button" variant="ghost" onClick={() => signOut("Signed out")} className="mt-2 h-11 w-full rounded-xl text-slate-600">
      <LogOut /> Sign out
    </Button>
  );
}

/** Signing in, step 2: the code from the authenticator app the admin already set up. */
export function TwoFactorForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // A quick check here shows simple mistakes at once. The server checks everything again.
    const check = totpCodeSchema.safeParse({ code });
    if (!check.success) return setError(check.error.issues[0]?.message ?? "Check the code and try again.");
    setError(null);
    setBusy(true);
    try {
      // Runs on our server. On success the server has saved the new (aal2) login cookies.
      const result = await verifyTwoFactorCode({ code });
      if (!result.ok) {
        setCode("");
        return setError(result.error);
      }
      toast.success("Signed in to the ops console");
      router.replace(destinationFor("admin", params.get("next")));
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="animate-rise-in">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
        <ShieldCheck className="size-6" />
      </span>
      <h1 className="mt-4 text-2xl font-bold tracking-tight">Two-step sign-in</h1>
      <p className="mt-1 text-sm text-slate-500">Open your authenticator app and type the 6-digit code for Mutiara with you.</p>

      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        <CodeField value={code} onChange={setCode} invalid={!!error} />
        <FormAlert>{error}</FormAlert>
        <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl bg-blue-700 text-[15px] shadow-lg shadow-blue-800/20 hover:bg-blue-800">
          {busy ? <LoaderCircle className="animate-spin" /> : <ArrowRight />}
          {busy ? "Checking…" : "Verify and continue"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">Lost your phone? Ask another Mutiara admin to reset your two-step sign-in.</p>
      <TwoFactorSignOut />
    </div>
  );
}
