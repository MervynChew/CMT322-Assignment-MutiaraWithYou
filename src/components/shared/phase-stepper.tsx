import { Check } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { NOT_STARTED, ROADBLOCK_PHASES } from "@/lib/roadblock-phases";

type StepState = "done" | "active" | "upcoming";

function stepStates(steps: readonly string[], current: number): StepState[] {
  const finished = current >= steps.length - 1;
  return steps.map((_, i) => (i < current || finished ? "done" : i === current ? "active" : "upcoming"));
}

/** Not "In progress": that is the name of a roadblock phase. */
const STATE_LABEL: Record<StepState, string> = { done: "Done", active: "Now", upcoming: "Upcoming" };

/**
 * Construction progress.
 * - `compact`: a row of numbered dots; hover or focus a dot to see its phase.
 * - default: a vertical timeline with every phase named (labels never overlap).
 *
 * It shows a roadblock's phases, unless it gets another list in `steps` (the stages of a station).
 * `current` is the place in that list; -1 means the work has not started, so every step is upcoming.
 * `numbered` is how many steps have a number. A step after those is the end, and shows a tick instead.
 */
export function PhaseStepper({
  current,
  compact,
  steps = ROADBLOCK_PHASES,
  word = "Phase",
  numbered = steps.length,
}: {
  current: number;
  compact?: boolean;
  steps?: readonly string[];
  word?: "Phase" | "Stage";
  numbered?: number;
}) {
  const states = stepStates(steps, current);
  const total = steps.length;
  const place = current < 0 ? NOT_STARTED : `${current < numbered ? `${current + 1} of ${numbered}: ` : ""}${steps[current]}`;

  if (compact) {
    return (
      <ol className="flex w-full items-center" aria-label={`Construction ${word.toLowerCase()} ${place}`}>
        {steps.map((phase, i) => {
          const state = states[i];
          const isEnd = i >= numbered;
          return (
            <li key={phase} className="relative flex flex-1 justify-center">
              {i > 0 && (
                <span
                  aria-hidden
                  className={cn("absolute top-1/2 right-1/2 h-0.5 w-full -translate-y-1/2", i <= current ? "bg-blue-600" : "bg-slate-200")}
                />
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    tabIndex={0}
                    aria-label={isEnd ? `Last step: ${phase}` : `${word} ${i + 1}: ${phase} (${STATE_LABEL[state]})`}
                    className={cn(
                      "relative z-10 flex size-7 cursor-help items-center justify-center rounded-full border-2 text-[11px] font-bold transition-all duration-200 outline-none",
                      "hover:scale-115 hover:shadow-md focus-visible:scale-115 focus-visible:ring-4 focus-visible:ring-blue-200",
                      state === "done" && "border-blue-600 bg-blue-600 text-white hover:ring-4 hover:ring-blue-100",
                      state === "active" && "border-blue-600 bg-white text-blue-700 ring-4 ring-blue-100 hover:ring-blue-200",
                      state === "upcoming" && "border-slate-200 bg-white text-slate-400 hover:border-slate-300 hover:text-slate-600",
                    )}
                  >
                    {state === "done" || isEnd ? <Check className="size-3.5" /> : i + 1}
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-center">
                  <span className="block text-xs tracking-wider uppercase opacity-70">
                    {isEnd ? "Last step" : `${word} ${i + 1} of ${numbered} · ${STATE_LABEL[state]}`}
                  </span>
                  <span className="font-semibold">{phase}</span>
                </TooltipContent>
              </Tooltip>
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <ol className="space-y-0">
      {steps.map((phase, i) => {
        const state = states[i];
        const last = i === total - 1;
        return (
          <li key={phase} className="relative flex items-center gap-3 py-1">
            {!last && (
              <span
                aria-hidden
                className={cn("absolute top-1/2 left-[13px] h-full w-0.5", i < current ? "bg-blue-600" : "bg-slate-200")}
              />
            )}
            <span
              className={cn(
                "relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold",
                state === "done" && "border-blue-600 bg-blue-600 text-white",
                state === "active" && "border-blue-600 bg-white text-blue-700 ring-4 ring-blue-100",
                state === "upcoming" && "border-slate-200 bg-white text-slate-400",
              )}
            >
              {state === "done" ? <Check className="size-3.5" /> : i + 1}
            </span>
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-sm",
                state === "active" ? "font-semibold text-blue-800" : state === "done" ? "text-slate-700" : "text-slate-400",
              )}
            >
              {phase}
            </span>
            <span
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                state === "active" ? "bg-blue-100 text-blue-800" : state === "done" ? "text-emerald-700" : "text-slate-400",
              )}
            >
              {STATE_LABEL[state]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
