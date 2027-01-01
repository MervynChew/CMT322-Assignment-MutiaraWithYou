"use client";

import { useEffect } from "react";
import { stillHere } from "@/lib/actions/session";
import { idleSignInPath, shouldPing } from "@/lib/auth/activity";
import { useStore } from "@/store/useStore";

/** A real person pressing, touching, typing or using the mouse wheel. Timers and animations do not fire these. */
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel"] as const;

/**
 * Tells our server "this person is still here" (at most every 15 seconds), so the 30-minute idle logout
 * also sees clicks that Next.js answers without the server. It shows nothing. The decision stays on the
 * server (src/lib/supabase/proxy.ts); if the server says the session has ended, we go to sign-in.
 */
export function ActivityPing() {
  const signedIn = useStore((s) => !!s.viewer && s.viewer.role !== "guest");

  useEffect(() => {
    if (!signedIn) return;
    // The page load that showed this screen already restarted the timer on the server.
    let lastPing: number | null = Date.now();
    let waiting = false;

    const onActivity = () => {
      const now = Date.now();
      if (waiting || !shouldPing(now, lastPing)) return;
      lastPing = now;
      waiting = true;
      stillHere()
        .then(({ signedOut }) => {
          // A full page load (not router.push) also clears every page Next.js kept in memory.
          if (signedOut) window.location.replace(idleSignInPath(window.location.pathname, window.location.search));
        })
        .catch(() => {
          // Offline or server down: the next request will tell.
        })
        .finally(() => {
          waiting = false;
        });
    };

    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, onActivity, { capture: true, passive: true });
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity, { capture: true });
    };
  }, [signedIn]);

  return null;
}
