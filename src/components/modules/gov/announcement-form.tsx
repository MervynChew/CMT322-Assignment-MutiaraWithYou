"use client";

import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { FileUp, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { AreaChoice } from "@/lib/areas";
import { cn } from "@/lib/utils";
import { useMinuteNow } from "@/hooks/use-now";
import { allowedAreas, areasFor, closedPeriod, matchProblem, suggestedPeriod, type PostedRoadblock } from "@/lib/post-match";
import { malaysiaDay, malaysiaMidnight } from "@/lib/time";
import type { Announcement } from "@/lib/types";
import { ANNOUNCEMENT_PDF_MAX_BYTES, type AnnouncementDraft } from "@/lib/validation/announcement";
import { AreaPicker } from "./area-picker";

/** What the form gives back: the draft, plus the PDF name and link so it can be previewed. */
export type AnnouncementValues = AnnouncementDraft & Pick<Announcement, "pdfName" | "pdfUrl">;

/** What saving said. A problem shows on the form and keeps what was typed; ok (or nothing) clears it. */
export type AnnouncementSaveResult = { ok: true } | { ok: false; message: string; field?: string };

// Date boxes hold "YYYY-MM-DD". The day is always read in Malaysia time, whatever time zone the
// admin's computer uses, so the day picked is the day saved.
const toInput = (iso?: string) => (iso ? malaysiaDay(iso) : "");
const toIso = (v: string) => (v ? malaysiaMidnight(v) : undefined);
const FIELDS_WITH_A_SPOT = ["title", "body", "areaIds", "period", "pdf"];

const NO_ROADBLOCKS: PostedRoadblock[] = [];

/** Title, details, affected location, period, priority and PDF attachment. Shared by the Post queue and the Announcements page. */
export function AnnouncementForm({
  initial,
  submitLabel,
  submitIcon,
  onSubmit,
  onCancel,
  idPrefix = "an",
  roadblocks = NO_ROADBLOCKS,
}: {
  initial?: Partial<AnnouncementValues>;
  submitLabel: string;
  submitIcon?: React.ReactNode;
  onSubmit: (values: AnnouncementValues) => void | Promise<AnnouncementSaveResult | void>;
  onCancel?: () => void;
  idPrefix?: string;
  /** Post tab: the roadblocks in the same post. The location and dates follow them (src/lib/post-match.ts). */
  roadblocks?: PostedRoadblock[];
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  // undefined = not touched yet, so the form can still fill it in from the roadblocks in the post.
  // Without roadblocks nothing is picked, so the admin has to choose a location.
  const [pickedAreas, setPickedAreas] = useState<AreaChoice | undefined>(initial?.areaIds);
  const [pickedStart, setPickedStart] = useState<string | undefined>(initial && toInput(initial.periodStart));
  const [pickedEnd, setPickedEnd] = useState<string | undefined>(initial && toInput(initial.periodEnd));
  const now = useMinuteNow();
  const areaIds = areasFor(pickedAreas, roadblocks);
  const closed = closedPeriod(roadblocks, areaIds);
  const suggested = now === null ? null : suggestedPeriod(roadblocks, areaIds, malaysiaDay(new Date(now).toISOString()));
  const effective = pickedStart ?? suggested?.start ?? "";
  const periodEnd = pickedEnd ?? suggested?.end ?? "";
  const [priority, setPriority] = useState<Announcement["priority"]>(initial?.priority ?? "info");
  const [pdf, setPdf] = useState<{ name: string; url?: string; size?: number; file?: File } | null>(
    initial?.pdfName ? { name: initial.pdfName, url: initial.pdfUrl } : null,
  );
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, startSaving] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  function pickPdf(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    if (f.type !== "application/pdf" && !f.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Only PDF files are supported.");
      return;
    }
    if (f.size > ANNOUNCEMENT_PDF_MAX_BYTES) {
      toast.error("The PDF must be 4 MB or smaller.");
      return;
    }
    // Object URL lets the PDF be previewed in the announcement popup this session.
    setPdf({ name: f.name, url: URL.createObjectURL(f), size: f.size, file: f });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (title.trim().length < 5) errs.title = "Title needs at least 5 characters.";
    if (body.trim().length < 10) errs.body = "Add a few details.";
    if (!areaIds) errs.areaIds = "Pick the affected location, or All areas.";
    if (periodEnd && !effective) errs.period = "Add the effective date too.";
    else if (effective && periodEnd && periodEnd < effective) errs.period = "Period end must be after the start.";
    const mismatch = areaIds && matchProblem({ areaIds, periodStart: effective || null, periodEnd: periodEnd || null }, roadblocks);
    if (mismatch) errs[mismatch.field] = mismatch.message;
    setErrors(errs);
    if (Object.keys(errs).length || !areaIds) return;

    const values: AnnouncementValues = {
      title: title.trim(),
      body: body.trim(),
      priority,
      areaIds,
      periodStart: toIso(effective),
      periodEnd: toIso(periodEnd),
      pdfName: pdf?.name,
      pdfUrl: pdf?.url,
      pdfFile: pdf?.file,
    };
    // A transition keeps "Saving…" on screen until the server has answered and the page has updated.
    startSaving(async () => {
      const result = await onSubmit(values);
      if (result && !result.ok) {
        // Keep everything that was typed, and show the server's message where it belongs.
        const spot = result.field && FIELDS_WITH_A_SPOT.includes(result.field) ? result.field : "form";
        setErrors({ [spot]: result.message });
        return;
      }
      setErrors({});
      setTitle("");
      setBody("");
      setPickedAreas(undefined);
      setPickedStart(undefined);
      setPickedEnd(undefined);
      setPriority("info");
      setPdf(null);
    });
  }

  const id = (s: string) => `${idPrefix}-${s}`;

  return (
    // grid-cols-1 keeps the form as wide as its card, so a long PDF name is cut with "…".
    <form onSubmit={submit} className="grid grid-cols-1 gap-4" noValidate>
      <div className="grid gap-1.5">
        <Label htmlFor={id("title")}>Title</Label>
        <Input id={id("title")} value={title} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!errors.title} placeholder="e.g. Weekend closure at Jalan Macallum" className="h-10 rounded-xl" />
        {errors.title && <p className="text-xs text-destructive">{errors.title}</p>}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={id("body")}>Details</Label>
        <Textarea id={id("body")} rows={4} value={body} onChange={(e) => setBody(e.target.value)} aria-invalid={!!errors.body} placeholder="What's happening, who is affected, and what should road users do?" className="rounded-xl" />
        {errors.body && <p className="text-xs text-destructive">{errors.body}</p>}
      </div>
      <div className="grid gap-1.5">
        <Label id={id("areas-label")} asChild>
          <span>Affected location</span>
        </Label>
        <AreaPicker
          value={areaIds}
          allowed={roadblocks.length ? allowedAreas(roadblocks) : undefined}
          onChange={(picked) => {
            setPickedAreas(picked);
            // The message goes away once the admin picks, not only on the next submit.
            setErrors((e) => ({ ...e, areaIds: "" }));
          }}
          labelId={id("areas-label")}
          errorId={errors.areaIds ? id("areas-error") : undefined}
        />
        {errors.areaIds && <p id={id("areas-error")} className="text-xs text-destructive">{errors.areaIds}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={id("date")}>Effective date</Label>
          <Input id={id("date")} type="date" value={effective} max={closed?.start} onChange={(e) => setPickedStart(e.target.value)} className="h-10 rounded-xl" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={id("end")}>Period ends</Label>
          <Input id={id("end")} type="date" value={periodEnd} min={closed?.end} onChange={(e) => setPickedEnd(e.target.value)} aria-invalid={!!errors.period} className="h-10 rounded-xl" />
        </div>
        {errors.period && <p className="col-span-2 text-xs text-destructive">{errors.period}</p>}
      </div>
      <div className="grid gap-1.5">
        <Label>Priority</Label>
        <ToggleGroup type="single" variant="outline" value={priority} onValueChange={(v) => v && setPriority(v as Announcement["priority"])} className="w-full">
          <ToggleGroupItem value="info" className="flex-1 data-[state=on]:bg-blue-50 data-[state=on]:text-blue-800">Info</ToggleGroupItem>
          <ToggleGroupItem value="important" className="flex-1 data-[state=on]:bg-amber-50 data-[state=on]:text-amber-800">Important</ToggleGroupItem>
          <ToggleGroupItem value="urgent" className="flex-1 data-[state=on]:bg-red-50 data-[state=on]:text-red-700">Urgent</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div className="grid grid-cols-1 gap-1.5">
        <Label>Attachment (PDF)</Label>
        {pdf ? (
          <div className="flex items-center gap-3 rounded-2xl border border-red-100 bg-red-50/50 p-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-red-600 text-[10px] font-bold text-white">PDF</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" title={pdf.name}>{pdf.name}</p>
              <p className="text-xs text-slate-500">{pdf.size ? `${(pdf.size / 1024).toFixed(0)} KB · ` : ""}ready to attach</p>
            </div>
            <Button type="button" variant="ghost" size="icon-sm" className="rounded-full" onClick={() => setPdf(null)} aria-label="Remove PDF">
              <X />
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              pickPdf(e.dataTransfer.files);
            }}
            className={cn(
              "flex items-center gap-3 rounded-2xl border-2 border-dashed p-4 text-left text-sm transition",
              dragging ? "border-blue-500 bg-blue-50" : "border-slate-300 hover:border-blue-400 hover:bg-blue-50/40",
            )}
          >
            <FileUp className="size-6 text-blue-700" />
            <span>
              <span className="font-medium">Upload traffic management plan</span>
              <span className="block text-xs text-slate-500">Drag a PDF here or click to browse</span>
            </span>
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            pickPdf(e.target.files);
            e.target.value = "";
          }}
        />
        {errors.pdf && <p className="text-xs text-destructive">{errors.pdf}</p>}
      </div>

      {errors.form && (
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {errors.form}
        </p>
      )}

      <div className="flex gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" className="h-10 rounded-full" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        )}
        <Button type="submit" className="h-10 flex-1 rounded-full bg-blue-700 hover:bg-blue-800" disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : submitIcon} {saving ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
