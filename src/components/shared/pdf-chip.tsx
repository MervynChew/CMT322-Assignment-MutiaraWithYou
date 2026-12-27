import { FileText } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The name of an attached PDF. The chip always has the same width, so a long name ends in "…"
 * and never pushes the card wider. On a very narrow screen it shrinks with the card.
 */
export function PdfChip({ name, className }: { name: string; className?: string }) {
  return (
    <span
      title={name}
      className={cn("inline-flex w-44 max-w-full items-center gap-1 rounded-full bg-white px-2 py-1 text-xs text-red-700 ring-1 ring-red-100", className)}
    >
      <FileText className="size-3 shrink-0" />
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}
