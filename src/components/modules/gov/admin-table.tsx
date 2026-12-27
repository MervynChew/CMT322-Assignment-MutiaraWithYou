"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, FilterX, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import type { Sort } from "@/lib/table";
import { cn } from "@/lib/utils";

/**
 * The parts every admin table is built from (announcements and reports), so they always look like
 * one application. Change a colour or a size here and both tables follow.
 */

/** The white card around a table: filters at the top, rows, then the footer. */
export function AdminTableCard({ children }: { children: React.ReactNode }) {
  return <Card className="gap-0 overflow-hidden rounded-3xl py-0 shadow-sm shadow-blue-900/[0.04] ring-blue-100">{children}</Card>;
}

/** The filter bar: a search box, then the filters. "Reset" shows only while a filter is on. */
export function AdminTableFilters({
  q,
  onSearch,
  placeholder,
  onReset,
  children,
}: {
  q: string;
  onSearch: (q: string) => void;
  placeholder: string;
  /** Leave out when no filter is on. */
  onReset?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3 border-b border-blue-100/70 bg-linear-to-r from-blue-50/60 to-white p-4">
      <div className="relative min-w-[200px] flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <Input value={q} onChange={(e) => onSearch(e.target.value)} placeholder={placeholder} className="h-9 rounded-full pl-9" />
      </div>
      {children}
      {onReset && (
        <Button variant="ghost" size="sm" className="rounded-full" onClick={onReset}>
          <FilterX /> Reset
        </Button>
      )}
    </div>
  );
}

/** One drop-down filter. The first option should be "All …". */
export function FilterSelect<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  /** Read out by screen readers, e.g. "Filter by status". */
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger className={cn("h-9 w-[150px] rounded-full data-[size=default]:h-9", className)} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The table itself, with the same row height and side space everywhere. */
export function AdminTable({ children }: { children: React.ReactNode }) {
  return (
    <Table className="[&_td]:py-2.5 [&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:first-child]:pl-4 [&_th:last-child]:pr-4">
      {children}
    </Table>
  );
}

/** A column header you can click to sort. */
export function SortHead<K extends string>({
  k,
  sort,
  onSort,
  children,
  className,
}: {
  k: K;
  sort: Sort<K>;
  onSort: (k: K) => void;
  children: React.ReactNode;
  className?: string;
}) {
  const active = sort.key === k;
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead className={className} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
      <button type="button" onClick={() => onSort(k)} className={cn("inline-flex items-center gap-1 uppercase hover:text-blue-700", active && "text-blue-700")}>
        {children} <Icon className="size-3.5" />
      </button>
    </TableHead>
  );
}

/** A small rounded label inside a row, such as "Viewed" or "Active". */
export function TableChip({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 align-middle text-xs font-semibold [&_svg]:size-3", className)}>{children}</span>
  );
}

/** One wide row with a message, used when there is nothing to list. */
export function AdminTableMessage({ colSpan, children }: { colSpan: number; children: React.ReactNode }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan} className="whitespace-normal">
        <div role="status" className="flex items-center justify-center gap-2 py-10 text-center text-slate-500">{children}</div>
      </TableCell>
    </TableRow>
  );
}

/** The footer: how many rows on the left, page buttons on the right. */
export function AdminTableFooter({
  count,
  page,
  pages,
  onPage,
}: {
  /** e.g. "16 reports" */
  count: string;
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  return (
    <div className="flex items-center justify-between border-t border-blue-100/70 bg-blue-50/30 px-4 py-3 text-sm text-slate-500">
      <span>{count}</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" className="rounded-full" disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</Button>
        <span className="tabular-nums">{page + 1} / {pages}</span>
        <Button variant="outline" size="sm" className="rounded-full" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}
