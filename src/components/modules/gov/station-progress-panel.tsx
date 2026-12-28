"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, TrainFront } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { updateStation } from "@/lib/actions/stations";
import { COMPLETED_STAGE, findStation, stageFill, stageText, STATION_STAGES } from "@/lib/stations";
import type { Station, StationFeed } from "@/lib/types";
import { parseStationUpdate } from "@/lib/validation/station";
import { Panel } from "./admin-shell";
import { rampBlue } from "./mini-charts";

/**
 * Dashboard: the construction stage of each LRT station. Press a station to choose or change it; it is
 * saved at once and shows on the home page. `feed` is null while the server reads the list.
 */
export function StationProgressPanel({ feed }: { feed: StationFeed | null }) {
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const stations = feed?.status === "ok" ? feed.stations : null;
  const editing = stations && editingCode ? findStation(stations, editingCode) : undefined;

  return (
    <Panel
      title="Station progress"
      icon={TrainFront}
      action={stations && <span className="text-xs text-slate-500">{stations.filter((s) => s.update).length} of {stations.length} updated</span>}
    >
      {stations ? (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {stations.map((s) => (
            <li key={s.code} className="min-w-0">
              <StationTile station={s} onOpen={() => setEditingCode(s.code)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-sm text-slate-500">{feed ? "Can't be shown right now." : "Loading…"}</p>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditingCode(null)}>
        <DialogContent className="rounded-3xl p-6 sm:max-w-md">
          {editing && (
            <StationForm
              key={editing.code}
              station={editing}
              // Close only this station's form: the admin may have opened another one while it was saving.
              onDone={() => setEditingCode((open) => (open === editing.code ? null : open))}
            />
          )}
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function StationTile({ station, onOpen }: { station: Station; onOpen: () => void }) {
  const { update } = station;
  const stage = update ? STATION_STAGES[update.stage] : "No update yet";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${station.code} ${station.name}: ${update ? stageText(update.stage) : stage}`}
      className="w-full rounded-2xl bg-slate-50 p-3 text-left text-xs transition-colors outline-none hover:bg-blue-50 focus-visible:ring-3 focus-visible:ring-blue-300"
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-mono font-semibold text-blue-700">{station.code}</span>
        <span className={update ? "font-semibold text-slate-900 tabular-nums" : "text-slate-400"}>
          {!update ? "–" : update.stage === COMPLETED_STAGE ? "Done" : `${update.stage + 1}/${COMPLETED_STAGE}`}
        </span>
      </span>
      <span className="mt-0.5 block truncate text-sm font-medium text-slate-700" title={station.name}>{station.name}</span>
      <span className="block truncate text-slate-500" title={stage}>{stage}</span>
      <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-blue-100/70">
        {update && <span className="block h-full rounded-full" style={{ width: `${stageFill(update.stage)}%`, background: rampBlue(stageFill(update.stage) / 100, 2) }} />}
      </span>
    </button>
  );
}

function StationForm({ station, onDone }: { station: Station; onDone: () => void }) {
  const { update } = station;
  // The Select works with text: "" is "nothing chosen yet", "0" is the first stage.
  const [stage, setStage] = useState(update ? String(update.stage) : "");
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  /** `next` is the chosen stage (undefined when nothing is chosen), or null to take the update away. */
  function save(next: number | null | undefined) {
    // Checked here for a quick answer; the server checks it again.
    const checked = parseStationUpdate({ code: station.code, stage: next });
    if (!checked.ok) return setProblem(checked.message);
    setProblem(null);
    startSaving(async () => {
      try {
        const result = await updateStation(checked.data);
        if (!result.ok) return setProblem(result.message);
        toast.success(next === null ? "Update cleared" : "Station updated", { description: station.name });
        onDone();
      } catch {
        setProblem("We can't reach our server. Check your connection and try again.");
      }
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8">{station.code} · {station.name}</DialogTitle>
        <DialogDescription>Shown on the home page right away.</DialogDescription>
      </DialogHeader>
      <form
        id="station-form"
        className="grid gap-1.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save(stage === "" ? undefined : Number(stage));
        }}
      >
        <Label htmlFor="station-stage">Construction stage</Label>
        <Select
          value={stage}
          onValueChange={(value) => {
            setStage(value);
            setProblem(null);
          }}
        >
          <SelectTrigger id="station-stage" aria-invalid={!!problem && stage === ""} className="w-full rounded-xl data-[size=default]:h-10">
            <SelectValue placeholder="Choose a stage" />
          </SelectTrigger>
          <SelectContent position="popper">
            {STATION_STAGES.map((name, i) => (
              <SelectItem key={name} value={String(i)}>{i === COMPLETED_STAGE ? "Completed (ready to operate)" : `${i + 1}. ${name}`}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
      </form>
      <DialogFooter className="gap-2">
        {update && (
          <Button variant="ghost" className="rounded-full sm:mr-auto" disabled={saving} onClick={() => save(null)}>
            Clear update
          </Button>
        )}
        <Button type="submit" form="station-form" disabled={saving} className="rounded-full bg-blue-700 hover:bg-blue-800">
          {saving && <LoaderCircle className="animate-spin" />}
          {saving ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </>
  );
}
