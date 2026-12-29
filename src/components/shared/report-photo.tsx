"use client";

/* eslint-disable @next/next/no-img-element -- private photos: the image optimiser would fetch them without the login, and keep a copy */
import { useState } from "react";
import { ImageIcon } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/** One photo on the paper copy of a report. A tap opens it large in a pop-up, on the same page. */
export function ReportPhoto({ address, label }: { address: string; label: string }) {
  const [failed, setFailed] = useState(false);

  return (
    <>
      {failed ? (
        <div className="construction-stripes flex aspect-square w-full items-center justify-center rounded-lg opacity-80">
          <span className="rounded-full bg-white/90 p-2"><ImageIcon className="size-4 text-slate-600" /></span>
        </div>
      ) : (
        <Dialog>
          <DialogTrigger aria-label={`Open ${label}`} className="block w-full cursor-zoom-in rounded-lg">
            <img src={address} alt={label} onError={() => setFailed(true)} className="aspect-square w-full rounded-lg object-cover" />
          </DialogTrigger>
          {/* inset-x-0 + mx-auto: the base style starts in the middle of the screen, so the photo would get only half of it. */}
          <DialogContent aria-describedby={undefined} className="inset-x-0 mx-auto w-fit translate-x-0 sm:max-w-[min(64rem,calc(100%-2rem))]">
            <DialogTitle className="pr-10">{label}</DialogTitle>
            <img src={address} alt={label} onError={() => setFailed(true)} className="mx-auto max-h-[calc(100dvh-8rem)] max-w-full rounded-lg object-contain" />
          </DialogContent>
        </Dialog>
      )}
      <p className="mt-1 truncate px-0.5 text-[10px] text-slate-500">{failed ? `${label} couldn't be loaded` : label}</p>
    </>
  );
}
