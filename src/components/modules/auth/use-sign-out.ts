"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { signOut } from "@/lib/actions/auth";

/**
 * Used by every "Sign out" button. The real work runs on our server: it ends the session in
 * Supabase and deletes the login cookies. Next.js then re-renders the layout, so the screen
 * state becomes "guest" by itself (see viewer-sync.tsx). Only after that do we go home.
 */
export function useSignOut() {
  const router = useRouter();
  return async (message: string, description?: string) => {
    try {
      await signOut();
    } catch {
      // Our server could not be reached, so the cookies are still there: say so honestly.
      toast.error("We couldn't sign you out", { description: "We can't reach our server. Try again in a moment." });
      return;
    }
    router.push("/");
    toast(message, { description });
  };
}
