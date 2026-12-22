"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Clock, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn } from "@/lib/actions/auth";
import { destinationFor } from "@/lib/auth/redirect";
import { signInSchema } from "@/lib/validation/auth";
import { FormAlert } from "./form-alert";
import { authInput, PasswordInput } from "./password-fields";

export function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const next = params.get("next");
  const wantsAdmin = next?.startsWith("/admin");
  // src/lib/supabase/proxy.ts sends people here with ?reason=idle after they rested too long.
  const wasIdle = params.get("reason") === "idle";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // A quick check here shows simple mistakes at once. The server checks everything again.
    const check = signInSchema.safeParse({ email, password });
    if (!check.success) return setError(check.error.issues[0]?.message ?? "Check the form and try again.");
    setError(null);
    setBusy(true);
    try {
      // Runs on our server. On success the server has set the HttpOnly login cookies.
      const result = await signIn({ email, password });
      if (!result.ok) return setError(result.error);
      toast.success(`Welcome back, ${result.name.split(" ")[0]}`);
      router.replace(destinationFor(result.role, next));
    } catch {
      // The request itself failed: no internet, or our server is down.
      setError("We can't reach our server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="animate-rise-in">
      <h1 className="text-2xl font-bold tracking-tight">{wantsAdmin ? "Sign in to the ops console" : "Welcome back"}</h1>
      <p className="mt-1 text-sm text-slate-500">
        {wantsAdmin ? "Use your Mutiara Line operations account." : "Sign in to file reports and manage your area alerts."}
      </p>

      {wasIdle && (
        <p role="status" className="mt-4 flex items-start gap-2 rounded-xl bg-blue-50 text-sm text-blue-800">
          <Clock className="mt-2.5 ml-3 size-4 shrink-0" />
          <span className="py-2 pr-3">For your safety, we signed you out after a period without activity. Please sign in again.</span>
        </p>
      )}

      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        <div className="grid gap-1.5">
          <Label htmlFor="si-email">Email</Label>
          <Input
            id="si-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@gmail.com"
            aria-invalid={!!error}
            className={authInput}
          />
        </div>
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="si-password">Password</Label>
            {/* Password reset is not built yet (a later task), so we say so instead of pretending to send an email. */}
            <button
              type="button"
              onClick={() => toast("Password reset is coming soon", { description: "For now, ask the Mutiara team to reset it for you." })}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Forgot password?
            </button>
          </div>
          <PasswordInput
            id="si-password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your password"
            aria-invalid={!!error}
          />
        </div>

        <FormAlert>{error}</FormAlert>

        <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl bg-blue-700 text-[15px] shadow-lg shadow-blue-800/20 hover:bg-blue-800">
          {busy ? <LoaderCircle className="animate-spin" /> : <ArrowRight />}
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">
        New to Mutiara with you?{" "}
        <Link href={`/sign-up${next ? `?next=${encodeURIComponent(next)}` : ""}`} replace className="font-semibold text-blue-700 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
