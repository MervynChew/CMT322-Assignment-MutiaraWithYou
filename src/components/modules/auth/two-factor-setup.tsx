"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, KeyRound, LoaderCircle, ShieldCheck, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmTwoFactorSetup, startTwoFactorSetup, type SetupStart } from "@/lib/actions/two-factor";
import { totpSetupSchema } from "@/lib/validation/two-factor";
import { FormAlert } from "./form-alert";
import { CodeField, TwoFactorSignOut } from "./two-factor-form";

const OFFLINE = "We can't reach our server. Check your connection and try again.";
const START_AGAIN = "That took too long. Start again.";

type Setup = Extract<SetupStart, { ok: true }>;

/**
 * First sign-in of an admin: add Mutiara with you to an authenticator app.
 * The setup starts only when the admin presses the button (a Server Action, never on page load),
 * because it changes data in Supabase.
 */
export function TwoFactorSetup() {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    setError(null);
    setBusy(true);
    try {
      const result = await startTwoFactorSetup();
      if (!result.ok) return setError(result.error);
      setSetup(result);
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!setup) return;
    const check = totpSetupSchema.safeParse({ factorId: setup.factorId, code });
    if (!check.success) return setError(check.error.issues[0]?.message ?? "Check the code and try again.");
    setError(null);
    setBusy(true);
    try {
      const result = await confirmTwoFactorSetup({ factorId: setup.factorId, code });
      if (!result.ok) {
        setCode("");
        if (result.error === START_AGAIN) setSetup(null);
        return setError(result.error);
      }
      toast.success("Two-step sign-in is on", { description: "You'll type a code from your app each time you sign in." });
      router.replace("/admin");
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(false);
    }
  }

  async function copySecret() {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(setup.secret);
      toast.success("Key copied");
    } catch {
      toast("Select the key and copy it yourself");
    }
  }

  return (
    <div className="animate-rise-in">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
        <ShieldCheck className="size-6" />
      </span>
      <h1 className="mt-4 text-2xl font-bold tracking-tight">Set up two-step sign-in</h1>
      <p className="mt-1 text-sm text-slate-500">
        Admins type a code from an authenticator app each time they sign in, so a stolen password alone can&apos;t open the console.
      </p>

      {!setup ? (
        <div className="mt-6 space-y-4">
          <p className="flex items-start gap-3 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
            <Smartphone className="mt-0.5 size-4 shrink-0 text-blue-700" />
            Install an authenticator app on your phone first, such as Google Authenticator or Microsoft Authenticator.
          </p>
          <FormAlert>{error}</FormAlert>
          <Button type="button" onClick={start} disabled={busy} className="h-11 w-full rounded-xl bg-blue-700 text-[15px] shadow-lg shadow-blue-800/20 hover:bg-blue-800">
            {busy ? <LoaderCircle className="animate-spin" /> : <KeyRound />}
            {busy ? "Starting…" : "Start setup"}
          </Button>
        </div>
      ) : (
        <form onSubmit={confirm} noValidate className="mt-6 space-y-5">
          <ol className="space-y-5 text-sm text-slate-600">
            <li>
              <p className="font-semibold text-slate-800">1. Scan this QR code with your app</p>
              {setup.qrCode ? (
                // A data: picture made from Supabase's SVG (see qrCodeImage). next/image cannot load it.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={setup.qrCode} alt="QR code for your authenticator app" width={192} height={192} className="mt-3 size-48 rounded-2xl bg-white p-2 ring-1 ring-slate-200" />
              ) : (
                <p className="mt-2">The QR code could not be shown. Type the key below instead.</p>
              )}
            </li>
            <li>
              <p className="font-semibold text-slate-800">2. Can&apos;t scan? Type this key in the app</p>
              <div className="mt-2 flex items-center gap-2">
                <code id="tf-secret" data-secret={setup.secret} className="min-w-0 flex-1 rounded-xl bg-slate-50 px-3 py-2 font-mono text-sm break-all text-slate-800 select-all ring-1 ring-slate-200">
                  {setup.secret.match(/.{1,4}/g)?.join(" ")}
                </code>
                <Button type="button" variant="outline" size="icon" onClick={copySecret} aria-label="Copy the key" className="rounded-xl">
                  <Copy />
                </Button>
              </div>
            </li>
            <li>
              <p className="mb-2 font-semibold text-slate-800">3. Type the 6-digit code your app shows</p>
              <CodeField value={code} onChange={setCode} invalid={!!error} />
            </li>
          </ol>
          <FormAlert>{error}</FormAlert>
          <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl bg-blue-700 text-[15px] shadow-lg shadow-blue-800/20 hover:bg-blue-800">
            {busy ? <LoaderCircle className="animate-spin" /> : <ShieldCheck />}
            {busy ? "Checking…" : "Turn on two-step sign-in"}
          </Button>
        </form>
      )}

      <TwoFactorSignOut />
    </div>
  );
}
