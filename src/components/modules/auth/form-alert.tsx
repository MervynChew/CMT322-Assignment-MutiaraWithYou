import { CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

/** A red message for a problem with the whole form (not one box). It slides open when there is a message. */
export function FormAlert({ children }: { children?: string | null }) {
  return (
    <div className={cn("grid transition-[grid-template-rows,opacity] duration-300", children ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
      <p role="alert" className="flex items-start gap-2 overflow-hidden rounded-xl bg-rose-50 text-sm text-rose-700">
        <CircleAlert className="mt-2.5 ml-3 size-4 shrink-0" />
        <span className="py-2 pr-3">{children}</span>
      </p>
    </div>
  );
}
