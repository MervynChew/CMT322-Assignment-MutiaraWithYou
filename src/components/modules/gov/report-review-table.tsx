"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronRight, Eye, EyeOff, FileDown, LoaderCircle, Star, StarOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { ReviewReports } from "@/hooks/use-report-review";
import { REPORT_CATEGORIES } from "@/lib/mock-data";
import { exportReportsPdf } from "@/lib/report-pdf";
import { needReview, reviewProblem } from "@/lib/report-review";
import { nextSort, pageOf, type Sort } from "@/lib/table";
import { formatDateTime } from "@/lib/time";
import type { Report, ReportAction } from "@/lib/types";
import { useCurrentUser } from "@/store/useStore";
import { AdminTable, AdminTableCard, AdminTableFilters, AdminTableFooter, AdminTableMessage, FilterSelect, SortHead, TableChip } from "./admin-table";

type SortKey = "id" | "roadblock" | "category" | "status" | "date" | "focus";

const categoryLabel = (v: string) => REPORT_CATEGORIES.find((c) => c.value === v)?.label ?? v;

export function ReportReviewTable({
  reports,
  waiting,
  review,
  onOpen,
}: {
  reports: Report[];
  /** Why the reports are not here (yet), or null. */
  waiting: string | null;
  review: ReviewReports;
  onOpen: (id: string) => void;
}) {
  const admin = useCurrentUser();

  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [focusOnly, setFocusOnly] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<Sort<SortKey>>({ key: "date", dir: "desc" });
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const fromT = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity;
    const toT = to ? new Date(`${to}T23:59:59`).getTime() : Infinity;
    const filtered = reports.filter((r) => {
      const t = new Date(r.createdAt).getTime();
      const latest = r.entries[r.entries.length - 1];
      return (
        (category === "all" || r.entries[0].category === category) &&
        (status === "all" || (status === "viewed" ? r.viewed : !r.viewed)) &&
        (!focusOnly || r.focused) &&
        t >= fromT &&
        t <= toT &&
        (!needle ||
          r.id.toLowerCase().includes(needle) ||
          r.road.toLowerCase().includes(needle) ||
          r.reporterName.toLowerCase().includes(needle) ||
          latest.note.toLowerCase().includes(needle))
      );
    });
    const val = (r: Report): string | number => {
      switch (sort.key) {
        case "id": return r.id;
        case "roadblock": return r.road;
        case "category": return categoryLabel(r.entries[0].category);
        case "status": return r.viewed ? 1 : 0;
        case "focus": return r.focused ? 1 : 0;
        case "date": return r.createdAt;
      }
    };
    return filtered.sort((a, b) => {
      const A = val(a);
      const B = val(b);
      const c = A < B ? -1 : A > B ? 1 : b.createdAt.localeCompare(a.createdAt);
      return sort.dir === "asc" ? c : -c;
    });
  }, [reports, q, category, status, focusOnly, from, to, sort]);

  const { rows: visible, page: current, pages } = pageOf(rows, page);
  const filtersActive = q || category !== "all" || status !== "all" || focusOnly || from || to;
  const focusCount = reports.filter((r) => r.focused).length;

  // Selection only counts reports that still exist.
  const selectedReports = reports.filter((r) => selected.has(r.id));
  const allRowsSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someRowsSelected = rows.some((r) => selected.has(r.id));

  function toggleSort(key: SortKey) {
    setSort((s) => nextSort(s, key));
  }

  function toggleRow(id: string, on: boolean) {
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleAll(on: boolean) {
    setSelected((s) => {
      const next = new Set(s);
      for (const r of rows) {
        if (on) next.add(r.id);
        else next.delete(r.id);
      }
      return next;
    });
  }

  /** Stars or unstars the selected reports, without the ones that are already like that. */
  function reviewSelected(action: ReportAction) {
    const ids = needReview(reports, [...selected], action);
    if (ids.length) review(ids, action);
  }

  async function exportSelected() {
    if (!selectedReports.length) return;
    setExporting(true);
    try {
      // Keep the table's order in the PDF.
      const order = new Map(rows.map((r, i) => [r.id, i]));
      const list = [...selectedReports].sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
      const file = await exportReportsPdf(list, { exportedBy: admin.name });
      toast.success(`Exported ${list.length} report${list.length === 1 ? "" : "s"}`, { description: file });
    } catch (e) {
      toast.error("Couldn't create the PDF", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setExporting(false);
    }
  }

  const resetPage = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(0);
  };

  function resetFilters() {
    setQ("");
    setCategory("all");
    setStatus("all");
    setFocusOnly(false);
    setFrom("");
    setTo("");
    setPage(0);
  }

  return (
    <AdminTableCard>
      <AdminTableFilters
        q={q}
        onSearch={resetPage(setQ)}
        placeholder="Search report ID, road, reporter…"
        onReset={filtersActive ? resetFilters : undefined}
      >
        <button
          type="button"
          aria-pressed={focusOnly}
          onClick={() => resetPage(setFocusOnly)(!focusOnly)}
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition",
            focusOnly ? "border-amber-300 bg-amber-100 text-amber-900" : "border-slate-200 text-slate-600 hover:bg-slate-50",
          )}
        >
          <Star className={cn("size-4", focusOnly ? "fill-amber-500 text-amber-500" : "text-amber-500")} />
          Focus
          <span className={cn("rounded-full px-1.5 text-xs", focusOnly ? "bg-amber-500 text-white" : "bg-slate-100 text-slate-600")}>{focusCount}</span>
        </button>
        <FilterSelect
          label="Filter by category"
          value={category}
          onChange={resetPage(setCategory)}
          options={[{ value: "all", label: "All categories" }, ...REPORT_CATEGORIES]}
          className="w-[190px]"
        />
        <FilterSelect
          label="Filter by status"
          value={status}
          onChange={resetPage(setStatus)}
          options={[
            { value: "all", label: "All statuses" },
            { value: "not-viewed", label: "Pending review" },
            { value: "viewed", label: "Viewed" },
          ]}
        />
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
          <Input type="date" aria-label="From date" value={from} onChange={(e) => resetPage(setFrom)(e.target.value)} className="h-9 w-[140px] rounded-full" />
          to
          <Input type="date" aria-label="To date" value={to} onChange={(e) => resetPage(setTo)(e.target.value)} className="h-9 w-[140px] rounded-full" />
        </div>
      </AdminTableFilters>

      {/* Selection / bulk actions */}
      <div
        className={cn(
          "flex flex-wrap items-center gap-2 border-b px-4 py-2.5 text-sm transition-colors",
          selectedReports.length ? "border-blue-200 bg-blue-100/60" : "border-blue-100/70 bg-white",
        )}
      >
        <span className={cn("font-medium", selectedReports.length ? "text-blue-900" : "text-slate-500")}>
          {selectedReports.length ? `${selectedReports.length} selected` : "Select reports to export or add to focus"}
        </span>
        {rows.length > 0 && !allRowsSelected && (
          <Button variant="link" size="sm" className="h-auto px-1 text-blue-700" onClick={() => toggleAll(true)}>
            Select all {rows.length}
            {filtersActive ? " matching" : ""}
          </Button>
        )}
        {selectedReports.length > 0 && (
          <>
            <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setSelected(new Set())}>
              <X /> Clear
            </Button>
            <span className="mx-1 hidden h-4 w-px bg-blue-200 sm:block" />
            <Button variant="outline" size="sm" className="rounded-full bg-white" onClick={() => reviewSelected("focused")}>
              <Star className="text-amber-500" /> Add to focus
            </Button>
            <Button variant="outline" size="sm" className="rounded-full bg-white" onClick={() => reviewSelected("unfocused")}>
              <StarOff /> Remove focus
            </Button>
          </>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="ml-auto">
              <Button size="sm" className="rounded-full bg-blue-700 hover:bg-blue-800" disabled={!selectedReports.length || exporting} onClick={exportSelected}>
                {exporting ? <LoaderCircle className="animate-spin" /> : <FileDown />}
                Export PDF{selectedReports.length ? ` (${selectedReports.length})` : ""}
              </Button>
            </span>
          </TooltipTrigger>
          {!selectedReports.length && <TooltipContent>Select one or more reports first</TooltipContent>}
        </Tooltip>
      </div>

      <AdminTable>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <Checkbox
                aria-label="Select all matching reports"
                checked={allRowsSelected ? true : someRowsSelected ? "indeterminate" : false}
                onCheckedChange={(v) => toggleAll(v === true)}
              />
            </TableHead>
            <SortHead sort={sort} onSort={toggleSort} k="focus" className="w-12">
              <Star className="size-3.5" />
              <span className="sr-only">Focus</span>
            </SortHead>
            <SortHead sort={sort} onSort={toggleSort} k="id">Report</SortHead>
            <SortHead sort={sort} onSort={toggleSort} k="roadblock">Roadblock</SortHead>
            <TableHead className="hidden md:table-cell">Reporter</TableHead>
            <SortHead sort={sort} onSort={toggleSort} k="category">Category</SortHead>
            <SortHead sort={sort} onSort={toggleSort} k="date">Filed</SortHead>
            <SortHead sort={sort} onSort={toggleSort} k="status">Status</SortHead>
            <TableHead className="text-right">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((r) => {
            const isSelected = selected.has(r.id);
            const starProblem = reviewProblem(r, r.focused ? "unfocused" : "focused");
            const statusProblem = reviewProblem(r, r.viewed ? "unviewed" : "viewed");
            return (
              <TableRow key={r.id} data-state={isSelected ? "selected" : undefined} className="cursor-pointer" onClick={() => onOpen(r.id)}>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox aria-label={`Select ${r.id}`} checked={isSelected} onCheckedChange={(v) => toggleRow(r.id, v === true)} />
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    aria-pressed={!!r.focused}
                    aria-label={r.focused ? `Remove ${r.id} from focus` : `Add ${r.id} to focus`}
                    aria-disabled={!!starProblem}
                    title={starProblem ?? (r.focused ? "In focus · click to remove" : "Add to focus")}
                    onClick={() => review([r.id], r.focused ? "unfocused" : "focused")}
                    className="rounded-full p-1 transition hover:bg-amber-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
                  >
                    <Star className={cn("size-4", r.focused ? "fill-amber-400 text-amber-500" : "text-slate-300 hover:text-amber-400")} />
                  </button>
                </TableCell>
                <TableCell className="font-mono text-xs text-blue-700">{r.id}</TableCell>
                <TableCell className="max-w-[220px] truncate font-medium">{r.road}</TableCell>
                <TableCell className="hidden text-slate-600 md:table-cell">{r.reporterName}</TableCell>
                <TableCell><span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{categoryLabel(r.entries[0].category)}</span></TableCell>
                <TableCell className="text-slate-600">
                  {formatDateTime(r.createdAt)}
                  {r.entries.length > 1 && <span className="ml-1 rounded-full bg-blue-50 px-1.5 text-[11px] font-semibold text-blue-700">+{r.entries.length - 1}</span>}
                </TableCell>
                <TableCell>
                  <TableChip className={r.viewed ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}>
                    {r.viewed ? <Eye /> : <EyeOff />}
                    {r.viewed ? "Viewed" : "Pending review"}
                  </TableChip>
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    size="xs"
                    variant={r.viewed ? "ghost" : "outline"}
                    className="rounded-full aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                    aria-disabled={!!statusProblem}
                    title={statusProblem ?? undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      review([r.id], r.viewed ? "unviewed" : "viewed");
                    }}
                  >
                    {r.viewed ? "Mark pending" : "Mark viewed"}
                  </Button>
                  <ChevronRight className="ml-1 inline size-4 text-slate-300" />
                </TableCell>
              </TableRow>
            );
          })}
          {visible.length === 0 && (
            <AdminTableMessage colSpan={9}>
              {waiting ?? (focusOnly && !focusCount ? "No reports in focus yet. Star a report to add it." : reports.length ? "No reports match these filters." : "No citizen reports yet.")}
            </AdminTableMessage>
          )}
        </TableBody>
      </AdminTable>

      <AdminTableFooter count={waiting ? "" : `${rows.length} report${rows.length === 1 ? "" : "s"}`} page={current} pages={pages} onPage={setPage} />
    </AdminTableCard>
  );
}
