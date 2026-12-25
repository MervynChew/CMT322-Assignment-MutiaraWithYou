"use client";

import { useState } from "react";
import { toast } from "sonner";
import { KeyRound, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { changePassword } from "@/lib/actions/profile";
import { fieldErrors, passwordChangeSchema } from "@/lib/validation/auth";
import { FieldError, FormAlert } from "./form-alert";
import { PasswordChecklist, PasswordInput, RuleItem } from "./password-fields";

type Box = "currentPassword" | "newPassword" | "confirm";
type Errors = Partial<Record<Box, string>>;
const EMPTY: Record<Box, string> = { currentPassword: "", newPassword: "", confirm: "" };

/**
 * The "Change password" box, shared by the citizen and admin profile pages.
 * The passwords stay only in this box's memory, and they are wiped when it closes.
 */
export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setForm(EMPTY);
    setErrors({});
    setFormError(null);
    onOpenChange(false);
  }

  const set = (k: Box) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const input = { currentPassword: form.currentPassword, newPassword: form.newPassword };
    // The same Zod rules the server uses, run here first so mistakes show at once, box by box.
    const check = passwordChangeSchema.safeParse(input);
    const err: Errors = check.success ? {} : fieldErrors(check.error);
    if (form.confirm !== form.newPassword || !form.confirm) err.confirm = "Passwords don't match.";
    setErrors(err);
    setFormError(null);
    if (Object.keys(err).length) return;

    setBusy(true);
    try {
      // Runs on our server, which checks everything again. The "type it again" box never leaves the browser.
      const result = await changePassword(input);
      if (!result.ok) {
        if (result.field) setErrors({ [result.field]: result.error });
        else setFormError(result.error);
        return;
      }
      toast.success("Password changed", {
        description: result.otherDevicesSignedOut
          ? "Your other devices were signed out. This one stays signed in."
          : "This device stays signed in.",
      });
      close();
    } catch {
      setFormError("We can't reach our server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const matches = form.confirm.length > 0 && form.confirm === form.newPassword;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Stay open while our server is working, so the answer is not lost.
        if (!next && !busy) close();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[28px] p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl">Change password</DialogTitle>
          <DialogDescription>Type your current password, then choose a new one. Your other devices will be signed out.</DialogDescription>
        </DialogHeader>

        <form id="change-password" onSubmit={submit} noValidate className="space-y-4">
          <div className="grid gap-1.5">
            <Label htmlFor="cp-current">Current password</Label>
            <PasswordInput
              id="cp-current"
              autoComplete="current-password"
              value={form.currentPassword}
              onChange={set("currentPassword")}
              aria-invalid={!!errors.currentPassword}
            />
            <FieldError>{errors.currentPassword}</FieldError>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="cp-new">New password</Label>
            <PasswordInput
              id="cp-new"
              autoComplete="new-password"
              value={form.newPassword}
              onChange={set("newPassword")}
              placeholder="Create a new password"
              aria-invalid={!!errors.newPassword}
              aria-describedby="cp-rules"
            />
            <PasswordChecklist id="cp-rules" password={form.newPassword} />
            <FieldError>{errors.newPassword}</FieldError>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="cp-confirm">Type the new password again</Label>
            <PasswordInput
              id="cp-confirm"
              autoComplete="new-password"
              value={form.confirm}
              onChange={set("confirm")}
              aria-invalid={!!errors.confirm}
            />
            <ul className="px-1 pt-0.5">
              <RuleItem ok={matches} touched={form.confirm.length > 0}>
                Passwords match
              </RuleItem>
            </ul>
            <FieldError>{errors.confirm}</FieldError>
          </div>

          <FormAlert>{formError}</FormAlert>
        </form>

        <DialogFooter className="gap-2">
          <DialogClose asChild>
            <Button variant="ghost" disabled={busy} className="h-11 flex-1 rounded-full text-blue-700">
              Cancel
            </Button>
          </DialogClose>
          <Button type="submit" form="change-password" disabled={busy} className="h-11 flex-1 rounded-full bg-blue-700 hover:bg-blue-800">
            {busy ? <LoaderCircle className="animate-spin" /> : <KeyRound />}
            {busy ? "Changing…" : "Change password"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
