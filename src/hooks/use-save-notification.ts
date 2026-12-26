"use client";

import { useState } from "react";
import { toast } from "sonner";
import { updateNotification } from "@/lib/actions/profile";
import { createNotificationSaver } from "@/lib/notification-saver";
import { useStore } from "@/store/useStore";

/**
 * Returns saveNotification(key, value) for the notification switches: the switch moves at once,
 * the server saves it, and a failed save flips it back with a message (see notification-saver.ts).
 * useState keeps one saver for the life of the screen, so it remembers which tap is the newest.
 */
export function useSaveNotification() {
  const [saveNotification] = useState(() =>
    createNotificationSaver({
      show: (key, value) => useStore.getState().setNotification(key, value),
      save: updateNotification,
      fail: (message) => toast.error(message),
    }),
  );
  return saveNotification;
}
