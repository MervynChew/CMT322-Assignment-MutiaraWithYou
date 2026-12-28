import { z } from "zod";
import { COMPLETED_STAGE } from "@/lib/stations";

/**
 * Rules for updating a station's stage. The form on the dashboard and the Server Action
 * (src/lib/actions/stations.ts) both use them, and the database checks the stage once more.
 */

const STAGE = "Choose a stage.";

/** Extra fields are dropped, so nobody can send who made the change or when. */
const stationUpdateSchema = z.object({
  /** One letter and two digits. Whether that station exists, the database knows. */
  code: z.string().regex(/^[A-Z]\d{2}$/),
  /** Index into STATION_STAGES. null takes the update away: the station shows "No update yet" again. */
  stage: z.number(STAGE).int(STAGE).min(0, STAGE).max(COMPLETED_STAGE, STAGE).nullable(),
});

export type StationUpdateInput = z.infer<typeof stationUpdateSchema>;
export type StationProblem = { ok: false; message: string };

/** Checks one station update, and gives the first problem when it is wrong. */
export function parseStationUpdate(input: unknown): { ok: true; data: StationUpdateInput } | StationProblem {
  const parsed = stationUpdateSchema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issue = parsed.error.issues[0];
  return { ok: false, message: issue.path[0] === "stage" ? issue.message : "We couldn't save this station. Try again." };
}
