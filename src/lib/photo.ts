import { PHOTO_MAX_BYTES } from "@/lib/validation/report";

/**
 * Makes a photo small in the browser, before it is sent (FR-16). A phone photo is often 5 to 12 MB,
 * but we keep at most 1 MB. Drawing it again also leaves out the hidden data of the original file,
 * such as the GPS place where the photo was taken.
 */

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** For the file picker, so a phone or computer offers only these. */
export const PHOTO_ACCEPT = PHOTO_TYPES.join(",");
/** Opening an even larger picture can crash the browser of a phone. */
const MAX_PICKED_BYTES = 30 * 1024 * 1024;

/** Why we can't use the file the person picked, or null when we can try. */
export function pickProblem(file: { type: string; size: number }): string | null {
  if (!PHOTO_TYPES.includes(file.type)) return "Use a JPG, PNG or WebP photo.";
  if (file.size > MAX_PICKED_BYTES) return "That photo is too big. Choose one under 30 MB.";
  return null;
}

/** The size of a picture when its long side is at most `longSide` pixels. Same shape, never larger than it was. */
export function fitInside(width: number, height: number, longSide: number): { width: number; height: number } {
  const scale = Math.min(1, longSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Best first: 1600 pixels is enough to read a road sign. The next ones are only for a photo that is still over 1 MB. */
const TRIES = [
  { longSide: 1600, quality: 0.82 },
  { longSide: 1600, quality: 0.6 },
  { longSide: 1100, quality: 0.6 },
  { longSide: 700, quality: 0.5 },
];

/** A new, small JPG of the photo. Throws when the browser can't open the file. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  // This also turns a photo that was taken sideways the right way up.
  const picture = await createImageBitmap(file);
  try {
    for (const { longSide, quality } of TRIES) {
      const { width, height } = fitInside(picture.width, picture.height, longSide);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const pen = canvas.getContext("2d");
      if (!pen) break;
      // A JPG has no see-through parts. Without this, those parts of a PNG would turn black.
      pen.fillStyle = "white";
      pen.fillRect(0, 0, width, height);
      pen.drawImage(picture, 0, 0, width, height);
      const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
      if (small && small.size <= PHOTO_MAX_BYTES) return small;
    }
  } finally {
    picture.close(); // gives the memory back at once
  }
  throw new Error("could not make this photo small enough");
}
