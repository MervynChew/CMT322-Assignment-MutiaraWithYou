"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CalendarDays, ChevronRight, CircleDot, Clock3, CloudOff, Eye, FileText, History, Loader2, MapPin, Megaphone, Pencil, Plus, Radio, Send, Siren, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AnnouncementDialog, PRIORITY } from "@/components/shared/announcement-dialog";
import { createAnnouncement, deleteAnnouncement, updateAnnouncement } from "@/lib/actions/announcements";
import { announcementRows, lifecycle, type AnnouncementFilters, type AnnouncementLife } from "@/lib/announcement-table";
import { areaText } from "@/lib/areas";
import { nextSort, pageOf } from "@/lib/table";
import { cn } from "@/lib/utils";
import { formatDateTime, relativeTime, periodText } from "@/lib/time";
import type { Announcement, AnnouncementFeed } from "@/lib/types";
import { announcementFormData } from "@/lib/validation/announcement";
import { useMinuteNow } from "@/hooks/use-now";
import { useStore } from "@/store/useStore";
import { AdminPageHeader, HeaderStat } from "./admin-shell";
import { AdminTable, AdminTableCard, AdminTableFilters, AdminTableFooter, AdminTableMessage, FilterSelect, SortHead, TableChip } from "./admin-table";
import { AnnouncementForm, type AnnouncementValues } from "./announcement-form";

const LIFE: Record<AnnouncementLife, { label: string; chip: string; Icon: typeof Eye }> = {
  active: { label: "Active", chip: "bg-emerald-50 text-emerald-700", Icon: CircleDot },
  upcoming: { label: "Upcoming", chip: "bg-blue-50 text-blue-700", Icon: Clock3 },
  expired: { label: "Expired", chip: "bg-slate-100 text-slate-500", Icon: History },
};

const NO_FILTERS: AnnouncementFilters = { q: "", priority: "all", life: "all", sort: { key: "date", dir: "desc" } };

function PriorityChip({ priority }: { priority: Announcement["priority"] }) {
  const p = PRIORITY[priority];
  return (
    <TableChip className={p.chip}>
      <span className={cn("size-1.5 rounded-full", p.dot)} /> {p.label}
    </TableChip>
  );
}

/** Empty until the browser knows the time. */
function LifeChip({ life }: { life: AnnouncementLife | null }) {
  if (!life) return null;
  const { label, chip, Icon } = LIFE[life];
  return <TableChip className={chip}><Icon /> {label}</TableChip>;
}

/**
 * The admin's list of announcements, read on the server from the database (`feed`).
 * Publish, edit and delete call Server Actions (src/lib/actions/announcements.ts). After a change,
 * the server sends the page back with the new list in the same reply, so nothing here reloads it.
 */
export function AnnouncementsManager({ feed }: { feed: AnnouncementFeed }) {
  const now = useMinuteNow();
  const announcements = feed.status === "ok" ? feed.announcements : [];
  const loaded = feed.status === "ok";
  const queued = useStore((s) => s.pendingAnnouncements.length);

  const [filters, setFilters] = useState(NO_FILTERS);
  const [page, setPage] = useState(0);
  const [composing, setComposing] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Announcement | null>(null);
  const [removing, startRemoving] = useTransition();

  async function publish(values: AnnouncementValues) {
    const result = await createAnnouncement(announcementFormData(values));
    if (result.ok) {
      setComposing(false);
      toast.success("Announcement published", { description: values.title });
    }
    return result;
  }

  async function saveEdit(values: AnnouncementValues) {
    if (!editing) return;
    // The admin took the old PDF off and did not pick a new one.
    const removePdf = !!editing.pdfName && !values.pdfName;
    const result = await updateAnnouncement(editing.id, announcementFormData(values, { removePdf }));
    if (result.ok) {
      setEditing(null);
      toast.success("Changes saved", { description: values.title });
    }
    return result;
  }

  function confirmDelete() {
    if (!deleting) return;
    const target = deleting;
    startRemoving(async () => {
      const result = await deleteAnnouncement(target.id);
      if (result.ok) {
        setDeleting(null);
        toast.success("Announcement deleted", { description: target.title });
      } else {
        toast.error("Not deleted", { description: result.message });
      }
    });
  }

  const { q, priority, life, sort } = filters;
  const rows = announcementRows(announcements, filters, now);
  const { rows: visible, page: current, pages } = pageOf(rows, page);
  const filtersActive = q !== "" || priority !== "all" || life !== "all";

  /** Change one filter and go back to the first page. */
  function filterBy(change: Partial<AnnouncementFilters>) {
    setFilters((f) => ({ ...f, ...change }));
    setPage(0);
  }
  const sortBy = (key: typeof sort.key) => setFilters((f) => ({ ...f, sort: nextSort(f.sort, key) }));

  const activeNow = now ? announcements.filter((a) => lifecycle(a, now) === "active").length : 0;

  return (
    <>
      <AdminPageHeader
        eyebrow="Announcements"
        title="Public notices"
        description="Everything here shows on the public dashboard."
        stats={
          <>
            {/* "–" when the list could not be read, never a made-up 0. */}
            <HeaderStat icon={Megaphone} value={loaded ? announcements.length : "–"} label="published" />
            <HeaderStat icon={Radio} value={loaded ? activeNow : "–"} label="active now" tone="bg-emerald-400 text-emerald-950" />
            <HeaderStat
              icon={Siren}
              value={loaded ? announcements.filter((a) => a.priority === "urgent").length : "–"}
              label="urgent"
              tone="bg-red-400 text-red-950"
            />
          </>
        }
        actions={
          <Button className="h-10 rounded-full bg-white text-slate-900 hover:bg-blue-50" onClick={() => setComposing(true)}>
            <Plus /> New announcement
          </Button>
        }
      />

      <div className="space-y-5">
        {queued > 0 && (
          <div className="flex items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
            <Megaphone className="size-4" />
            {queued} announcement{queued > 1 ? "s are" : " is"} queued in a post and will publish with your roadblock changes.
            <Link href="/admin/post" className="ml-auto font-medium underline underline-offset-2">Open Post</Link>
          </div>
        )}

        <AdminTableCard>
          <AdminTableFilters
            q={q}
            onSearch={(text) => filterBy({ q: text })}
            placeholder="Search announcements…"
            onReset={filtersActive ? () => filterBy({ ...NO_FILTERS, sort }) : undefined}
          >
            <FilterSelect
              label="Filter by priority"
              value={priority}
              onChange={(v) => filterBy({ priority: v })}
              options={[
                { value: "all", label: "All priorities" },
                { value: "urgent", label: "Urgent" },
                { value: "important", label: "Important" },
                { value: "info", label: "Info" },
              ]}
            />
            <FilterSelect
              label="Filter by status"
              value={life}
              onChange={(v) => filterBy({ life: v })}
              options={[
                { value: "all", label: "All statuses" },
                { value: "active", label: "Active" },
                { value: "upcoming", label: "Upcoming" },
                { value: "expired", label: "Expired" },
              ]}
            />
          </AdminTableFilters>

          {/* Narrow screens hide some columns. Their values then show under the title, so nothing is lost. */}
          <AdminTable>
            <TableHeader>
              <TableRow>
                <SortHead sort={sort} onSort={sortBy} k="title">Announcement</SortHead>
                <SortHead sort={sort} onSort={sortBy} k="priority" className="hidden md:table-cell">Priority</SortHead>
                <TableHead className="hidden lg:table-cell">Location</TableHead>
                <TableHead className="hidden xl:table-cell">Period</TableHead>
                <SortHead sort={sort} onSort={sortBy} k="date" className="hidden md:table-cell">Posted</SortHead>
                <SortHead sort={sort} onSort={sortBy} k="status" className="hidden md:table-cell">Status</SortHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((a) => {
                const period = periodText(a);
                const status = now ? lifecycle(a, now) : null;
                const posted = formatDateTime(a.date);
                return (
                  <TableRow key={a.id} className="cursor-pointer" onClick={() => setPreviewId(a.id)}>
                    {/* w-full + max-w-0: this column takes the space the others leave, and long text is cut with "…". */}
                    <TableCell className="w-full max-w-0 whitespace-normal">
                      <p className="line-clamp-2 leading-snug font-medium wrap-anywhere">{a.title}</p>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        {a.pdfName && (
                          <span title={a.pdfName} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-50 px-1.5 text-[11px] font-semibold text-red-700">
                            <FileText className="size-3" /> PDF
                          </span>
                        )}
                        <p className="min-w-0 truncate text-xs text-slate-500">{a.body}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 text-xs text-slate-500 *:mt-1.5 xl:hidden">
                        <span className="inline-flex flex-wrap gap-1.5 md:hidden"><PriorityChip priority={a.priority} /> <LifeChip life={status} /></span>
                        <span className="inline-flex items-center gap-1 lg:hidden"><MapPin className="size-3 shrink-0" /> {areaText(a.areaIds, 2)}</span>
                        {period && <span className="inline-flex items-center gap-1"><CalendarDays className="size-3 shrink-0" /> {period}</span>}
                        <span className="md:hidden">Posted {posted}</span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell"><PriorityChip priority={a.priority} /></TableCell>
                    <TableCell className="hidden text-slate-600 lg:table-cell" title={areaText(a.areaIds)}>{areaText(a.areaIds, 2)}</TableCell>
                    <TableCell className="hidden text-slate-600 xl:table-cell">{period ?? <span className="text-slate-400">No set period</span>}</TableCell>
                    <TableCell className="hidden text-slate-600 md:table-cell">
                      {posted}
                      {now && <span className="block text-xs text-slate-400">{relativeTime(a.date, now)}</span>}
                    </TableCell>
                    <TableCell className="hidden md:table-cell"><LifeChip life={status} /></TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end">
                        {/* A click on a button must not also open the preview, which is what a click on the row does. */}
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <Button variant="ghost" size="icon-sm" className="rounded-full text-slate-500 hover:text-blue-700" onClick={() => setPreviewId(a.id)} aria-label={`Preview ${a.title}`} title="Preview">
                            <Eye />
                          </Button>
                          <Button variant="outline" size="xs" className="rounded-full max-sm:size-7 max-sm:p-0" onClick={() => setEditing(a)} aria-label={`Edit ${a.title}`}>
                            <Pencil /> <span className="max-sm:hidden">Edit</span>
                          </Button>
                          <Button variant="ghost" size="icon-sm" className="rounded-full text-slate-400 hover:text-rose-600" onClick={() => setDeleting(a)} aria-label={`Delete ${a.title}`} title="Delete">
                            <Trash2 />
                          </Button>
                        </div>
                        <ChevronRight className="ml-1 size-4 shrink-0 text-slate-300 max-sm:hidden" />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {!loaded && (
                <AdminTableMessage colSpan={7}>
                  <span className="flex items-center gap-2 text-amber-900">
                    <CloudOff className="size-4 shrink-0" /> Announcements can&apos;t be loaded right now. Refresh in a minute.
                  </span>
                </AdminTableMessage>
              )}
              {loaded && rows.length === 0 && (
                <AdminTableMessage colSpan={7}>
                  {announcements.length ? "No announcements match these filters." : "No announcements yet."}
                </AdminTableMessage>
              )}
            </TableBody>
          </AdminTable>

          {/* "Not loaded" when the list could not be read, never a made-up 0. */}
          <AdminTableFooter
            count={loaded ? `${rows.length} announcement${rows.length === 1 ? "" : "s"}` : "Not loaded"}
            page={current}
            pages={pages}
            onPage={setPage}
          />
        </AdminTableCard>
      </div>

      {/* Compose */}
      <Dialog open={composing} onOpenChange={setComposing}>
        <DialogContent className="scroll-inset max-h-[90vh] overflow-y-auto rounded-3xl p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-xl">New announcement</DialogTitle>
            <DialogDescription>Publishes immediately to the public dashboard.</DialogDescription>
          </DialogHeader>
          <AnnouncementForm
            idPrefix="new"
            submitLabel="Publish now"
            submitIcon={<Send />}
            onCancel={() => setComposing(false)}
            onSubmit={publish}
          />
        </DialogContent>
      </Dialog>

      {/* Edit */}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="scroll-inset max-h-[90vh] overflow-y-auto rounded-3xl p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-xl">Edit announcement</DialogTitle>
            <DialogDescription>Changes appear on the public dashboard right away.</DialogDescription>
          </DialogHeader>
          {editing && (
            <AnnouncementForm
              key={editing.id}
              idPrefix="edit"
              initial={editing}
              submitLabel="Save changes"
              onCancel={() => setEditing(null)}
              onSubmit={saveEdit}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="rounded-3xl p-6 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete announcement?</DialogTitle>
            <DialogDescription>“{deleting?.title}” will be removed from the public dashboard.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button variant="ghost" className="rounded-full" disabled={removing}>Cancel</Button>
            </DialogClose>
            <Button variant="destructive" className="rounded-full" onClick={confirmDelete} disabled={removing}>
              {removing ? <Loader2 className="animate-spin" /> : <Trash2 />} {removing ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AnnouncementDialog announcement={announcements.find((a) => a.id === previewId) ?? null} onOpenChange={(o) => !o && setPreviewId(null)} />
    </>
  );
}
