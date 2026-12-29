"use client";

/* eslint-disable @next/next/no-img-element -- previews of photos that are still in the browser */
import { useEffect, useRef, useState } from "react";
import { ImagePlus, LoaderCircle, X } from "lucide-react";
import type { ReadyPhoto } from "@/hooks/use-report-photos";
import { PHOTO_ACCEPT } from "@/lib/photo";
import { cn } from "@/lib/utils";
import { MAX_PHOTOS } from "@/lib/validation/report";

/**
 * A photo that is not sent yet. The browser gives it an address of its own ("blob:..."), which keeps
 * the photo in memory. So the address lives only as long as the preview is on the screen.
 */
function Preview({ blob, alt }: { blob: Blob; alt: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <img ref={ref} alt={alt} className="size-full object-cover" />;
}

/** The photo box of the report form: tap or drop to add, X to remove. */
export function ImageDropzone({
  id,
  photos,
  preparing,
  disabled,
  onAdd,
  onRemove,
}: {
  /** For the label of the box. */
  id: string;
  photos: ReadyPhoto[];
  /** How many photos are being made small right now. */
  preparing: number;
  /** While the report is being sent. */
  disabled: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const closed = disabled || photos.length + preparing >= MAX_PHOTOS;

  return (
    // Dropping is handled here and not on the button, so it also works while the button is off.
    // Without this, the browser would open the dropped photo itself.
    <div
      className="space-y-3"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(!closed);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!disabled) onAdd(Array.from(e.dataTransfer.files));
      }}
    >
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={closed}
        className={cn(
          "flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-all",
          dragging ? "scale-[1.01] border-blue-500 bg-blue-50" : "border-slate-300 bg-white/60 hover:border-blue-400 hover:bg-blue-50/50",
          closed && "pointer-events-none opacity-50",
        )}
      >
        <span className="flex size-11 items-center justify-center rounded-full bg-blue-100 text-blue-700">
          <ImagePlus className="size-5" />
        </span>
        <span className="text-sm font-medium">
          Drop site photos here or <span className="text-blue-700 underline underline-offset-2">browse</span>
        </span>
        <span className="text-xs text-slate-500">JPG, PNG or WebP · up to {MAX_PHOTOS} photos</span>
      </button>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={PHOTO_ACCEPT}
        multiple
        hidden
        disabled={closed}
        onChange={(e) => {
          onAdd(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      {photos.length + preparing > 0 && (
        <ul className="grid grid-cols-4 gap-2">
          {photos.map((photo, i) => (
            <li key={photo.id} className="relative aspect-square overflow-hidden rounded-xl ring-1 ring-slate-200">
              <Preview blob={photo.blob} alt={`Photo ${i + 1}`} />
              <button
                type="button"
                onClick={() => onRemove(photo.id)}
                disabled={disabled}
                aria-label={`Remove photo ${i + 1}`}
                className="absolute top-1 right-1 flex size-7 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
          {Array.from({ length: preparing }, (_, i) => (
            <li key={i} role="status" aria-label="Preparing photo" className="flex aspect-square items-center justify-center rounded-xl bg-slate-100 text-slate-400 ring-1 ring-slate-200">
              <LoaderCircle className="size-5 animate-spin" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
