"use client";

import { useState } from "react";
import { pickProblem, shrinkPhoto } from "@/lib/photo";
import { MAX_PHOTOS } from "@/lib/validation/report";

/** A photo that is ready to send: already small, and still only in the browser. */
export type ReadyPhoto = { id: string; blob: Blob };

/** The photos of a report that is not sent yet. */
export function useReportPhotos() {
  const [photos, setPhotos] = useState<ReadyPhoto[]>([]);
  /** How many are being made small right now. The report must wait for them. */
  const [preparing, setPreparing] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);

  async function add(files: File[]) {
    const room = Math.max(0, MAX_PHOTOS - photos.length - preparing);
    const chosen = files.slice(0, room);
    setProblem(files.length > room ? `You can add up to ${MAX_PHOTOS} photos. The rest were left out.` : null);
    setPreparing((n) => n + chosen.length);

    // One after the other: a large photo needs a lot of memory while it is open, and a phone has little.
    for (const file of chosen) {
      try {
        const wrong = pickProblem(file);
        if (wrong) setProblem(wrong);
        else {
          const blob = await shrinkPhoto(file);
          setPhotos((list) => [...list, { id: crypto.randomUUID(), blob }]);
        }
      } catch {
        setProblem("We couldn't open that photo. Try another one.");
      }
      setPreparing((n) => n - 1);
    }
  }

  function remove(id: string) {
    setPhotos((list) => list.filter((photo) => photo.id !== id));
    setProblem(null);
  }

  function clear() {
    setPhotos([]);
    setProblem(null);
  }

  return { photos, preparing, problem, add, remove, clear };
}
