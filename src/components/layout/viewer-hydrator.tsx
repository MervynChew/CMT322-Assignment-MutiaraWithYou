"use client";

import { useEffect } from "react";
import type { Viewer } from "@/lib/types";
import { useStore } from "@/store/useStore";

/**
 * Browser part: puts the server's answer into the screen state, so the navbar, the
 * profile page and the sign-in prompts draw the right thing. It shows nothing itself.
 * After sign-in or sign-out, Next.js re-renders the layout, so this runs again with the new viewer.
 */
export function ViewerHydrator({ viewer }: { viewer: Viewer }) {
  useEffect(() => {
    useStore.getState().setViewer(viewer);
  }, [viewer]);
  return null;
}
