"use client";

import { useState } from "react";
import { toast } from "sonner";
import { setAreaFollowed } from "@/lib/actions/areas";
import { createSwitchSaver } from "@/lib/switch-saver";
import { useStore } from "@/store/useStore";

/**
 * Returns followArea(areaId, follow) for the area switches: the switch moves at once, the server
 * saves it, and a failed save flips it back with a message (see switch-saver.ts).
 * useState keeps one saver for the life of the screen, so it remembers which tap is the newest.
 */
export function useFollowArea() {
  const [followArea] = useState(() =>
    createSwitchSaver<string>({
      show: (areaId, follow) => useStore.getState().showAreaFollowed(areaId, follow),
      save: async (areaId, follow) => {
        const result = await setAreaFollowed({ areaId, follow });
        return result.ok ? { ok: true, value: result.followed } : result;
      },
      fail: (message) => toast.error(message),
    }),
  );
  return followArea;
}
