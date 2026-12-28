/** A rectangle on the screen, in pixels from the top-left corner (like getBoundingClientRect). */
export type ScreenBox = { left: number; top: number; right: number; bottom: number };

/**
 * How far a map must move, [right, down] in pixels, so that `box` on it lies inside `free`.
 * [0, 0] when it already does. When the box is bigger than the free space, its top-left corner wins,
 * because that is where people start reading.
 */
export function shiftInto(box: ScreenBox, free: ScreenBox): [number, number] {
  const along = (start: number, end: number, freeStart: number, freeEnd: number) => {
    const past = Math.max(0, end - freeEnd);
    return start - past < freeStart ? start - freeStart : past;
  };
  return [along(box.left, box.right, free.left, free.right), along(box.top, box.bottom, free.top, free.bottom)];
}
