"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { isRealAccount, syncViewerUser } from "@/lib/auth/viewer";
import { fitRadius } from "@/lib/blocked-zone";
import { ADMIN_USER_ID, CURRENT_USER_ID, SAMPLE_USERS } from "@/lib/mock-data";
import type {
  ActivityItem,
  ArchivedRoadblock,
  PastRoadblockFeed,
  PendingAnnouncement,
  LatLng,
  PendingChange,
  Report,
  ReportEntry,
  ReportLogEntry,
  Role,
  Roadblock,
  RoadblockFeed,
  RoadblocksStatus,
  TravelMode,
  User,
  Viewer,
} from "@/lib/types";

let counter = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Where the viewer is, from their device (used for nearby alerts). */
export type UserPosition = LatLng & { label: string; accuracy?: number; at: string };

type NewChange = { kind: PendingChange["kind"]; roadblock: Roadblock };

type State = {
  /** True once the server's viewer has been applied to the screen (avoids a guest flash). */
  sessionReady: boolean;
  /** True once the screen settings saved in this browser have been read. */
  storageReady: boolean;
  /** Who is signed in, as the server checked it (null until it arrives). Never saved in the browser. */
  viewer: Viewer | null;
  /** Copy of viewer.role for drawing screens. The server never trusts it. */
  role: Role;
  /** Signed-in account, or null for a guest. Copied from the viewer. */
  sessionUserId: string | null;
  /** Kinds of traffic the public map and feed show roadblocks for. */
  modeFilter: TravelMode[];
  /** When the viewer last opened the announcements list (drives the unread badge). */
  announcementsSeenAt: string | null;
  users: User[];
  /**
   * Roadblocks the public sees (map, home page, report form). A copy of the server's list, only to
   * draw the screens: the real ones are in the database, and this copy is never saved in the browser.
   */
  roadblocks: Roadblock[];
  /** "ok" once a list has arrived. Before that, or after a failure, never tell people a road is open. */
  roadblocksStatus: RoadblocksStatus;
  /** When the server read the list we show (milliseconds). */
  roadblocksReadAt: number;
  /**
   * Past roadblocks: off the public map, but kept so admins can restore them. Newest first.
   * The server sends them only to an admin; for everyone else this stays empty.
   */
  archive: ArchivedRoadblock[];
  archiveStatus: RoadblocksStatus;
  archiveReadAt: number;
  reports: Report[];
  pendingChanges: PendingChange[];
  /**
   * Announcements drafted in the Post tab, not yet posted (they stay only in this tab).
   * Published announcements live in the database (src/lib/data/announcements.ts), not here.
   */
  pendingAnnouncements: PendingAnnouncement[];
  /**
   * The switch in the Post tab. On: Post waits for an announcement, so the admin does not forget it.
   * Off: only the roadblocks are posted. It goes back on for every new post.
   */
  needsAnnouncement: boolean;
  activity: ActivityItem[];
  /** Viewer position for nearby alerts (unknown until they share it). */
  position: UserPosition | null;
};

type Actions = {
  /** Called with the server's answer to "who is signed in?" (see components/layout/viewer-hydrator.tsx). */
  setViewer: (viewer: Viewer) => void;
  /** Called once the screen settings saved in this browser have been read. */
  markStorageReady: () => void;
  /** Called with the server's list of roadblocks (see components/layout/roadblocks-sync.tsx). */
  showRoadblocks: (feed: RoadblockFeed) => void;
  /** The same for the past roadblocks, on admin pages. */
  showPastRoadblocks: (feed: PastRoadblockFeed) => void;

  setModeFilter: (modes: TravelMode[]) => void;
  markAnnouncementsSeen: () => void;

  updateUser: (id: string, patch: Partial<Omit<User, "id">>) => void;
  /** Shows an area as followed or not. Saving it is the job of useFollowArea (hooks/use-follow-area.ts). */
  showAreaFollowed: (areaId: string, follow: boolean) => void;
  setNotification: (key: keyof User["notifications"], value: boolean) => void;

  queueChange: (change: NewChange) => void;
  discardChange: (id: string) => void;
  clearChanges: () => void;
  /**
   * Call only after the server saved the post (publishPost). Takes what was posted off the receipt;
   * a draft added while the post was on its way stays. The posted roadblocks themselves come back
   * from the database, with the server's answer (showRoadblocks).
   */
  markPosted: (changeIds: string[], announcementIds: string[]) => void;
  queueAnnouncement: (a: Omit<PendingAnnouncement, "id">) => void;
  setNeedsAnnouncement: (on: boolean) => void;
  discardPendingAnnouncement: (id: string) => void;

  createReport: (roadblockId: string, entry: Omit<ReportEntry, "at">) => string;
  appendToReport: (reportId: string, entry: Omit<ReportEntry, "at">) => void;
  /** Marks a report viewed / pending review, recording which admin did it. */
  setReportViewed: (reportId: string, viewed: boolean) => void;
  /** Adds / removes a report from the admin focus list, recording which admin did it. */
  setReportFocus: (reportIds: string[], focused: boolean) => void;

  setPosition: (p: UserPosition | null) => void;
};

export type Store = State & Actions;

const ALL_MODES: TravelMode[] = ["car", "motorcycle", "pedestrian"];

/** No past roadblocks on the screen (yet). */
const NO_ARCHIVE: Pick<State, "archive" | "archiveStatus" | "archiveReadAt"> = { archive: [], archiveStatus: "loading", archiveReadAt: 0 };

/**
 * Copies the server's viewer into the screen state. It waits until both have arrived:
 * the viewer, and the settings saved in this browser (reading those replaces the user list).
 */
function applyViewer(s: Pick<State, "viewer" | "storageReady" | "users">): Partial<State> {
  if (!s.viewer || !s.storageReady) return {};
  const v = s.viewer;
  return {
    role: v.role,
    sessionUserId: v.role === "guest" ? null : v.id,
    users: syncViewerUser(s.users, v),
    sessionReady: true,
  };
}

export const useStore = create<Store>()(
  persist(
    (set, get) => ({
      sessionReady: false,
      storageReady: false,
      viewer: null,
      role: "guest",
      sessionUserId: null,
      modeFilter: ALL_MODES,
      announcementsSeenAt: null,
      users: SAMPLE_USERS,
      roadblocks: [],
      roadblocksStatus: "loading",
      roadblocksReadAt: 0,
      ...NO_ARCHIVE,
      reports: [],
      activity: [],
      pendingChanges: [],
      pendingAnnouncements: [],
      needsAnnouncement: true,
      position: null,

      setViewer: (viewer) =>
        set((s) => ({
          viewer,
          ...applyViewer({ ...s, viewer }),
          // After an admin signs out, the next person on this computer must not find the past roadblocks here.
          ...(viewer.role === "admin" ? {} : NO_ARCHIVE),
        })),
      markStorageReady: () => set((s) => ({ storageReady: true, ...applyViewer({ ...s, storageReady: true }) })),

      showRoadblocks: (feed) =>
        set((s) => {
          // A page visited earlier can hand over its older list again when it comes back on screen.
          if (feed.readAt < s.roadblocksReadAt) return {};
          if (feed.status === "ok") return { roadblocks: feed.roadblocks, roadblocksStatus: "ok", roadblocksReadAt: feed.readAt };
          // A list we already have stays on the screen; it is only a little old.
          return s.roadblocksStatus === "ok" ? {} : { roadblocksStatus: "failed", roadblocksReadAt: feed.readAt };
        }),

      showPastRoadblocks: (feed) =>
        set((s) => {
          if (feed.readAt < s.archiveReadAt) return {};
          if (feed.status === "ok") return { archive: feed.past, archiveStatus: "ok", archiveReadAt: feed.readAt };
          return s.archiveStatus === "ok" ? {} : { archiveStatus: "failed", archiveReadAt: feed.readAt };
        }),

      setModeFilter: (modes) => set({ modeFilter: modes.length ? modes : ALL_MODES }),
      markAnnouncementsSeen: () => set({ announcementsSeenAt: new Date().toISOString() }),

      updateUser: (id, patch) =>
        set((s) => ({ users: s.users.map((u) => (u.id === id ? { ...u, ...patch } : u)) })),

      showAreaFollowed: (areaId, follow) =>
        set((s) => ({
          users: s.users.map((u) => {
            if (u.id !== s.sessionUserId) return u;
            const others = u.subscriptions.filter((x) => x !== areaId);
            return { ...u, subscriptions: follow ? [...others, areaId] : others };
          }),
        })),

      setNotification: (key, value) =>
        set((s) => ({
          users: s.users.map((u) =>
            u.id === s.sessionUserId ? { ...u, notifications: { ...u.notifications, [key]: value } } : u,
          ),
        })),

      queueChange: (asked) =>
        set((s) => {
          // Everything on the receipt has a circle that covers its drawn lines, also an older roadblock
          // that is restored without opening it. A removed one stays exactly as it was.
          const change: NewChange = asked.kind === "remove" ? asked : { ...asked, roadblock: fitRadius(asked.roadblock) };
          const at = new Date().toISOString();
          const id = change.roadblock.id;
          const existing = s.pendingChanges.find((c) => c.roadblock.id === id);
          /** Swaps the existing receipt line for `next` (or drops it). */
          const replace = (next: PendingChange | null) => ({
            pendingChanges: next
              ? s.pendingChanges.map((c) => (c === existing ? next : c))
              : s.pendingChanges.filter((c) => c !== existing),
          });
          const off = change.kind === "remove" || change.kind === "done";
          const line = (c: PendingChange) => ({ pendingChanges: [...s.pendingChanges, c] });

          if (change.kind === "restore") {
            if (!s.archive.some((a) => a.roadblock.id === id)) return {};
            // It is off the map, so any other change queued for it is too old to be posted: restore takes its place.
            const next: PendingChange = { id: existing?.id ?? uid("chg"), kind: "restore", at, roadblock: change.roadblock };
            return existing ? replace(next) : line(next);
          }

          if (existing) {
            // Collapse multiple changes to the same roadblock into one receipt line.
            switch (existing.kind) {
              case "add":
              case "restore":
                // Not on the public map yet: taking it down again just drops the line.
                return off ? replace(null) : replace({ ...existing, roadblock: change.roadblock, at });
              case "edit":
                // Removing discards the unposted edits; marking done keeps them.
                if (change.kind === "remove") return replace({ id: existing.id, kind: "remove", at, roadblock: existing.before });
                if (change.kind === "done") return replace({ id: existing.id, kind: "done", at, roadblock: change.roadblock, before: existing.before });
                return replace({ ...existing, roadblock: change.roadblock, at });
              default:
                return {}; // already queued to come off the map
            }
          }

          const live = s.roadblocks.find((r) => r.id === id);
          switch (change.kind) {
            case "edit":
            case "done":
              if (!live) return {};
              return line({ id: uid("chg"), kind: change.kind, at, roadblock: change.roadblock, before: live });
            case "remove":
              // Keep the roadblock as it is live (not with unsaved edits), so a restore brings that back.
              return live ? line({ id: uid("chg"), kind: "remove", at, roadblock: live }) : {};
            default:
              return line({ id: uid("chg"), kind: "add", at, roadblock: change.roadblock });
          }
        }),

  discardChange: (id) => set((s) => ({ pendingChanges: s.pendingChanges.filter((c) => c.id !== id) })),
  clearChanges: () => set({ pendingChanges: [], pendingAnnouncements: [], needsAnnouncement: true }),

  queueAnnouncement: (a) => set((s) => ({ pendingAnnouncements: [...s.pendingAnnouncements, { ...a, id: uid("an") }] })),
  setNeedsAnnouncement: (on) => set({ needsAnnouncement: on }),
  discardPendingAnnouncement: (id) =>
    set((s) => ({ pendingAnnouncements: s.pendingAnnouncements.filter((a) => a.id !== id) })),

  markPosted: (changeIds, announcementIds) =>
    set((s) => {
      const at = new Date().toISOString();
      const posted = s.pendingChanges.filter((c) => changeIds.includes(c.id));
      const log = posted.map((c): ActivityItem => ({ id: uid("ac"), at, kind: "post", text: POST_LOG[c.kind](c.roadblock.road) }));
      return {
        pendingChanges: s.pendingChanges.filter((c) => !changeIds.includes(c.id)),
        pendingAnnouncements: s.pendingAnnouncements.filter((a) => !announcementIds.includes(a.id)),
        needsAnnouncement: true,
        activity: [...log.reverse(), ...s.activity],
      };
    }),

  createReport: (roadblockId, entry) => {
    const max = Math.max(...get().reports.map((r) => Number(r.id.replace("RPT-", "")) || 0), 1000);
    const id = `RPT-${max + 1}`;
    const at = new Date().toISOString();
    const report: Report = {
      id,
      roadblockId,
      userId: get().sessionUserId ?? CURRENT_USER_ID,
      createdAt: at,
      viewed: false,
      entries: [{ ...entry, at }],
    };
    set((s) => ({
      reports: [report, ...s.reports],
      activity: [{ id: uid("ac"), at, kind: "report", text: `New report ${id}` }, ...s.activity],
    }));
    return id;
  },

  appendToReport: (reportId, entry) =>
    set((s) => ({
      reports: s.reports.map((r) =>
        r.id === reportId ? { ...r, entries: [...r.entries, { ...entry, at: new Date().toISOString() }] } : r,
      ),
    })),

  setReportViewed: (reportId, viewed) =>
    set((s) => {
      const report = s.reports.find((r) => r.id === reportId);
      if (!report || report.viewed === viewed) return {};
      const entry = logEntry(s, viewed ? "viewed" : "unviewed");
      return {
        reports: s.reports.map((r) => (r.id === reportId ? { ...r, viewed, log: [...(r.log ?? []), entry] } : r)),
        activity: viewed
          ? [{ id: uid("ac"), at: entry.at, kind: "review", text: `${entry.adminName} reviewed ${reportId}` }, ...s.activity]
          : s.activity,
      };
    }),

  setReportFocus: (reportIds, focused) =>
    set((s) => {
      const ids = new Set(reportIds.filter((id) => s.reports.some((r) => r.id === id && !!r.focused !== focused)));
      if (!ids.size) return {};
      const entry = logEntry(s, focused ? "focused" : "unfocused");
      return {
        reports: s.reports.map((r) => (ids.has(r.id) ? { ...r, focused, log: [...(r.log ?? []), entry] } : r)),
        activity: focused
          ? [{ id: uid("ac"), at: entry.at, kind: "review", text: `${entry.adminName} added ${[...ids].join(", ")} to focus` }, ...s.activity]
          : s.activity,
      };
    }),

  setPosition: (position) => set({ position }),
    }),
    {
      name: "mutiara-with-you",
      version: 2,
      storage: createJSONStorage(() => localStorage),
      // Read in <Providers> after hydration so the server HTML and first client render agree.
      skipHydration: true,
      // Only screen settings are saved in the browser. Who is signed in (role, user id) is never
      // saved here, and neither are real accounts' names or emails: they come from the server each time.
      partialize: (s) => ({
        users: s.users.filter((u) => !isRealAccount(u)),
        modeFilter: s.modeFilter,
        announcementsSeenAt: s.announcementsSeenAt,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>;
        // Older versions saved real accounts and the role; ignore those. Saved users may also
        // miss newer notification settings.
        const saved = (p.users ?? []).filter((u) => !isRealAccount(u));
        const users = (saved.length ? saved : current.users).map((u) => ({
          ...u,
          notifications: {
            email: true,
            whatsapp: false,
            sms: false,
            smartLocation: false,
            ...(u.notifications as Partial<User["notifications"]>),
          },
        }));
        return {
          ...current,
          users,
          modeFilter: p.modeFilter?.length ? p.modeFilter : current.modeFilter,
          announcementsSeenAt: p.announcementsSeenAt ?? null,
        };
      },
    },
  ),
);

// ---------- Selectors & derived helpers ----------

const adminName = (s: State) => s.users.find((u) => u.id === ADMIN_USER_ID)?.name ?? "Admin";

/** Log line attributed to the signed-in admin. */
function logEntry(s: State, action: ReportLogEntry["action"]): ReportLogEntry {
  return { at: new Date().toISOString(), action, adminId: ADMIN_USER_ID, adminName: adminName(s) };
}

/** Activity feed wording for each posted roadblock change. */
const POST_LOG: Record<PendingChange["kind"], (road: string) => string> = {
  add: (road) => `Added ${road}`,
  edit: (road) => `Updated ${road}`,
  remove: (road) => `Removed ${road}`,
  done: (road) => `Marked ${road} as done`,
  restore: (road) => `Restored ${road}`,
};

/** Changes that take a roadblock off the public map (Post asks before posting these). */
export const takesDown = (c: PendingChange) => c.kind === "remove" || c.kind === "done";

/** A roadblock by id, including past ones (reports stay linked to a roadblock after it comes off the map). */
export function findRoadblock(s: Pick<State, "roadblocks" | "archive">, id: string | undefined): Roadblock | undefined {
  if (!id) return undefined;
  return s.roadblocks.find((r) => r.id === id) ?? s.archive.find((a) => a.roadblock.id === id)?.roadblock;
}

/** Placeholder shown (blurred) behind the sign-in prompt for guests. */
const GUEST_PREVIEW: User = {
  id: "guest",
  name: "Your Name",
  email: "you@gmail.com",
  phone: "+60 12-000 0000",
  subscriptions: ["bayan-baru", "sungai-nibong"],
  notifications: { email: true, whatsapp: true, sms: false, smartLocation: true },
};

export const useCurrentUser = () =>
  useStore((s) => s.users.find((u) => u.id === s.sessionUserId) ?? GUEST_PREVIEW);

/** Reports belong to this id (the demo citizen's id while signed out, for previews). */
export const useSessionUserId = () => useStore((s) => s.sessionUserId ?? CURRENT_USER_ID);

/** Roadblocks as they would look after the admin's queued (uncommitted) changes. */
export function applyPending(roadblocks: Roadblock[], pending: PendingChange[]): Roadblock[] {
  let next = [...roadblocks];
  for (const c of pending) {
    // Another admin may have restored the same one already: then it is in the list, so don't draw it twice.
    if (c.kind === "add" || c.kind === "restore") next = [...next.filter((r) => r.id !== c.roadblock.id), c.roadblock];
    if (c.kind === "edit") next = next.map((r) => (r.id === c.roadblock.id ? c.roadblock : r));
    if (takesDown(c)) next = next.filter((r) => r.id !== c.roadblock.id);
  }
  return next;
}

export const newRoadblockId = () => uid("rb");
export const newSegmentId = () => uid("seg");
