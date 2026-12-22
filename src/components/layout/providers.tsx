"use client";

import { useEffect } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { useStore } from "@/store/useStore";
import { ActivityPing } from "./activity-ping";

/**
 * Once on the client: restore the screen settings saved in this browser, then shift
 * the mock database to today's date. Both run after hydration, so the server
 * HTML and the first client render always match.
 *
 * Order matters: zustand's persist saves on every update, so any update made
 * before the settings are restored would overwrite them. Who is signed in is not
 * read here: it comes from the server (see viewer-sync.tsx).
 */
function ClientBootstrap() {
  useEffect(() => {
    Promise.resolve(useStore.persist.rehydrate()).finally(() => {
      useStore.getState().rebaseSeed();
      useStore.getState().markStorageReady();
    });
  }, []);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={200}>
      <ClientBootstrap />
      <ActivityPing />
      {children}
      <Toaster theme="light" position="bottom-center" richColors />
    </TooltipProvider>
  );
}
