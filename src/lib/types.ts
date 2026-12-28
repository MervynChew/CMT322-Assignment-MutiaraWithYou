export type Role = "guest" | "public" | "admin";

/**
 * Who is looking at the page, as our server checked it from the login cookie.
 * The browser keeps a copy only to draw the right screens; the server never trusts that copy.
 */
export type Viewer =
  | { role: "guest" }
  | {
      role: "public" | "admin";
      id: string;
      name: string;
      email: string;
      phone: string;
      /** When the account was made (profiles.created_at, an ISO time), or null if unreadable. */
      memberSince: string | null;
      /** The person's saved notification switches (columns in profiles). */
      notifications: Notifications;
      /** Ids of the areas they follow (rows in area_subscriptions). */
      followedAreas: string[];
    };

export type LatLng = { lat: number; lng: number };

export type Area = LatLng & {
  id: string;
  name: string;
};

export type Place = LatLng & {
  id: string;
  name: string;
  area: string;
};

export type ClosureType = "full" | "partial";
export type RoadblockStatus = "scheduled" | "active" | "completed";

/** Who a roadblock blocks. A roadblock can affect several kinds of traffic. */
export type TravelMode = "car" | "motorcycle" | "pedestrian";

/** One Mutiara LRT station. Codes follow the line's numbering (S31 … S02, A01). */
export type Station = LatLng & {
  code: string;
  name: string;
  /** Landmarks and transport links within walking distance. */
  nearby: string[];
  /** Where the two routes meet. */
  interchange: boolean;
  /** A train depot sits beside this station. */
  depot: boolean;
  /** In the plan, but not final yet. */
  provisional: boolean;
  /** No opening date has been published for it. */
  openingUnknown: boolean;
  /** Its construction stage. Missing while no admin has entered one. */
  update?: StationUpdate;
};

/** The stage one station is in, as an admin entered it. */
export type StationUpdate = {
  /** Index into STATION_STAGES (src/lib/stations.ts). */
  stage: number;
  /** When it was last changed. */
  updatedAt: string;
};

/** The piece of line from one station to the next, with its curves. */
export type StationLink = {
  from: string;
  to: string;
  /** main: KOMTAR to PSR-A. sea: Penang Sentral to Macallum. */
  route: "main" | "sea";
  path: LatLng[];
};

/** The whole LRT line: the stations, and the pieces of line in travel order. */
export type LrtNetwork = { stations: Station[]; links: StationLink[] };

/** The LRT line as the server read it: ready, or the database could not be reached. */
export type StationFeed = ({ status: "ok" } & LrtNetwork) | { status: "failed" };

/**
 * A stretch of road drawn by an admin. Paths are snapped to the road network,
 * so they follow streets instead of cutting across buildings.
 */
export type ClosureSegment = {
  id: string;
  kind: ClosureType;
  road: string;
  path: LatLng[];
  lengthM: number;
  /** Who this stretch blocks. Falls back to the roadblock's own setting when missing. */
  modes?: TravelMode[];
};

/**
 * The way round a roadblock, drawn by an admin along real roads (see src/lib/detour.ts).
 * `roads` are the road names in driving order, for "via A → B".
 */
export type DetourRoute = {
  path: LatLng[];
  roads: string[];
  lengthM: number;
};

/** Daily closure window in 24h "HH:mm" format, e.g. 08:00 – 17:00. */
export type DailyWindow = { start: string; end: string };

export type Roadblock = LatLng & {
  id: string;
  road: string;
  areaId: string;
  closure: ClosureType;
  /**
   * Who the roadblock blocks (at least one). Each drawn stretch can set its own;
   * this applies when nothing is drawn and is the default for new stretches.
   */
  modes: TravelMode[];
  /** Size of the blocked zone around the pin in metres (used when no stretch is drawn). */
  radiusM: number;
  status: RoadblockStatus;
  startDate: string; // ISO
  endDate: string; // ISO
  dailyWindow?: DailyWindow;
  phaseIndex: number; // place in ROADBLOCK_PHASES
  /** Closed stretches drawn on the map (one roadblock can span several roads). */
  segments?: ClosureSegment[];
  description: string;
  /** The admin's detour note, in words (may be empty). */
  detour: string;
  /** The detour drawn on the map, if one was drawn. */
  detourRoute?: DetourRoute;
  image: string;
  lastUpdated: string; // ISO
};

/**
 * The roadblocks on the public map as the server read them: ready, or the database could not be
 * reached. `readAt` is when (milliseconds), so an older answer never replaces a newer one.
 */
export type RoadblockFeed = { readAt: number } & ({ status: "ok"; roadblocks: Roadblock[] } | { status: "failed" });

/** The past roadblocks as the server read them, only ever sent to an admin. `readAt`: see RoadblockFeed. */
export type PastRoadblockFeed = { readAt: number } & ({ status: "ok"; past: ArchivedRoadblock[] } | { status: "failed" });

/** Has the list arrived? Until it is "ok", the screens must not say that there are no roadblocks. */
export type RoadblocksStatus = "loading" | RoadblockFeed["status"];

export type ReportCategory =
  | "inaccurate-status"
  | "wrong-period"
  | "safety-hazard"
  | "congestion"
  | "other";

export type ReportEntry = {
  at: string; // ISO
  note: string;
  category: ReportCategory;
  observedAt: string; // ISO
  images: string[]; // file names (mock upload)
  /** Browser object URLs for photos uploaded this session (seed data has none). */
  imageUrls?: string[];
  /** Older entries: how far from the pin the reporter was when filing, and where. */
  distanceM?: number;
  positionLabel?: string;
};

/** Who handled a report and when: kept so every view / focus change is attributable. */
export type ReportLogEntry = {
  at: string; // ISO
  action: "viewed" | "unviewed" | "focused" | "unfocused";
  adminId: string;
  adminName: string;
};

export type Report = {
  id: string;
  roadblockId: string;
  userId: string;
  createdAt: string; // ISO
  viewed: boolean;
  /** Flagged by an admin for follow-up. */
  focused?: boolean;
  /** First entry is the original report; later entries are appended updates. */
  entries: ReportEntry[];
  log?: ReportLogEntry[];
};

/** A public notice, saved in public.announcements (see src/lib/data/announcement-feed.ts). */
export type Announcement = {
  id: string;
  title: string;
  body: string;
  date: string; // ISO (posting date)
  /** Start of the first day, Malaysia time (ISO). */
  periodStart?: string;
  /** Start of the last day, Malaysia time (ISO). */
  periodEnd?: string;
  pdfName?: string;
  /** Public link to the PDF in Storage (or, for a draft not yet posted, a link to the file in this browser). */
  pdfUrl?: string;
  priority: "info" | "important" | "urgent";
  /** Ids of the areas it is about (src/lib/areas.ts). Empty means all areas. */
  areaIds: string[];
  author: string;
};

/** The announcement list as the server read it: ready, or the database could not be reached. */
export type AnnouncementFeed = { status: "ok"; announcements: Announcement[] } | { status: "failed" };

export type User = {
  id: string;
  name: string;
  email: string;
  phone: string;
  subscriptions: string[]; // area ids
  notifications: Notifications;
};

/** Notification switches. Saved in profiles; nothing is sent yet (FR-15). */
export type Notifications = {
  /** Citizens: announcement emails. Admins: an email for each new citizen report. */
  email: boolean;
  /** Citizens only: announcements on WhatsApp. Needs a phone number; removing the phone turns it off. */
  whatsapp: boolean;
  /** Citizens only: announcements by SMS. Needs a phone number; removing the phone turns it off. */
  sms: boolean;
  /** Citizens only: alerts for the areas they follow. Only the on/off choice: a location is never saved. */
  smartLocation: boolean;
};

/**
 * A roadblock taken off the public map and home page: marked done once its
 * works finished, or removed by an admin. Admins still see it under Past
 * roadblocks and can restore it (e.g. after removing the wrong one).
 */
export type ArchivedRoadblock = {
  roadblock: Roadblock;
  reason: "done" | "removed";
  at: string; // ISO
  /** Admin who posted it. */
  by: string;
};

export type PendingChange =
  | { id: string; kind: "add"; at: string; roadblock: Roadblock }
  | { id: string; kind: "edit"; at: string; roadblock: Roadblock; before: Roadblock }
  /** Taken off the public map; kept under Past roadblocks. */
  | { id: string; kind: "remove"; at: string; roadblock: Roadblock }
  /** Completed works taken off the public map; kept under Past roadblocks. */
  | { id: string; kind: "done"; at: string; roadblock: Roadblock; before: Roadblock }
  /** A past roadblock put back on the public map. */
  | { id: string; kind: "restore"; at: string; roadblock: Roadblock };

/**
 * Announcement drafted in the Post tab, published together with roadblock changes.
 * `pdfFile` is the PDF the admin picked, kept in the browser until Post sends it.
 */
export type PendingAnnouncement = Omit<Announcement, "date" | "author"> & { pdfFile?: File };

export type ActivityItem = {
  id: string;
  at: string; // ISO
  kind: "post" | "announcement" | "review" | "report";
  text: string;
};
