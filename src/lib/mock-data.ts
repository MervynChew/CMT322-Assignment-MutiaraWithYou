import type { LatLng, Place, ReportCategory, TravelMode, User } from "./types";
import { AREAS } from "./areas";

/** Traffic a roadblock can affect, in display order. */
export const TRAVEL_MODES: { value: TravelMode; label: string; short: string }[] = [
  { value: "car", label: "Cars", short: "Car" },
  { value: "motorcycle", label: "Motorcycles", short: "Motorcycle" },
  { value: "pedestrian", label: "Pedestrians", short: "Pedestrian" },
];

export const REPORT_CATEGORIES: { value: ReportCategory; label: string }[] = [
  { value: "inaccurate-status", label: "Inaccurate closure status" },
  { value: "wrong-period", label: "Wrong closure period" },
  { value: "safety-hazard", label: "Safety hazard" },
  { value: "congestion", label: "Heavy congestion" },
  { value: "other", label: "Other" },
];

// Not sample data: the real area list lives in src/lib/areas.ts. It is passed on here for the screens that still use sample data.
export { AREAS };

export const PLACES: Place[] = [
  ...AREAS.map((a) => ({ ...a, area: a.name })),
  { id: "airport", name: "Penang International Airport", area: "Bayan Lepas", lat: 5.2971, lng: 100.277 },
  { id: "usm", name: "Universiti Sains Malaysia", area: "Gelugor", lat: 5.3559, lng: 100.3025 },
  { id: "queensbay-mall", name: "Queensbay Mall", area: "Queensbay", lat: 5.3337, lng: 100.3066 },
  { id: "gurney", name: "Gurney Plaza", area: "Pulau Tikus", lat: 5.4375, lng: 100.3095 },
  { id: "spice", name: "SPICE Arena", area: "Bayan Baru", lat: 5.329, lng: 100.286 },
  { id: "penang-hill", name: "Penang Hill Lower Station", area: "Air Itam", lat: 5.424, lng: 100.269 },
  { id: "ferry", name: "Swettenham Pier", area: "George Town", lat: 5.418, lng: 100.344 },
  { id: "jelutong-market", name: "Jelutong Market", area: "Jelutong", lat: 5.393, lng: 100.317 },
  { id: "pulau-tikus", name: "Pulau Tikus", area: "Pulau Tikus", lat: 5.429, lng: 100.315 },
  { id: "air-itam", name: "Air Itam Market", area: "Air Itam", lat: 5.4, lng: 100.278 },
  { id: "fiz", name: "Bayan Lepas Free Industrial Zone", area: "Bayan Lepas", lat: 5.3005, lng: 100.269 },
  { id: "balik-pulau", name: "Balik Pulau", area: "Balik Pulau", lat: 5.35, lng: 100.234 },
  { id: "komtar", name: "Komtar", area: "George Town", lat: 5.4146, lng: 100.3293 },
  { id: "penang-sentral", name: "Penang Sentral", area: "Butterworth", lat: 5.3945, lng: 100.3655 },
];

/** Named road anchor points, used to label the roads a suggested route travels on. */
export const ROAD_ANCHORS: (LatLng & { name: string })[] = [
  { name: "Lebuhraya Tun Dr Lim Chong Eu", lat: 5.405, lng: 100.338 },
  { name: "Lebuhraya Tun Dr Lim Chong Eu", lat: 5.385, lng: 100.327 },
  { name: "Lebuhraya Tun Dr Lim Chong Eu", lat: 5.36, lng: 100.318 },
  { name: "Lebuhraya Tun Dr Lim Chong Eu", lat: 5.34, lng: 100.31 },
  { name: "Lebuhraya Tun Dr Lim Chong Eu", lat: 5.32, lng: 100.302 },
  { name: "Jalan Sultan Azlan Shah", lat: 5.346, lng: 100.3 },
  { name: "Jalan Sultan Azlan Shah", lat: 5.335, lng: 100.295 },
  { name: "Jalan Bayan Lepas", lat: 5.305, lng: 100.275 },
  { name: "Jalan Bayan Lepas", lat: 5.315, lng: 100.285 },
  { name: "Jalan Masjid Negeri", lat: 5.385, lng: 100.305 },
  { name: "Jalan Air Itam", lat: 5.402, lng: 100.29 },
  { name: "Jalan Dato Keramat", lat: 5.412, lng: 100.318 },
  { name: "Jalan Burma", lat: 5.425, lng: 100.318 },
  { name: "Jalan Gelugor", lat: 5.373, lng: 100.309 },
  { name: "Jalan Tengah", lat: 5.322, lng: 100.288 },
  { name: "Persiaran Mahsuri", lat: 5.328, lng: 100.283 },
  { name: "Jalan Paya Terubong", lat: 5.38, lng: 100.285 },
  { name: "Jalan Tun Sardon", lat: 5.36, lng: 100.255 },
  { name: "Jalan Teluk Kumbar", lat: 5.29, lng: 100.245 },
  { name: "Jalan Sungai Dua", lat: 5.357, lng: 100.296 },
  { name: "Jalan Magazine", lat: 5.413, lng: 100.326 },
  { name: "Jalan Macallum", lat: 5.41, lng: 100.335 },
  { name: "Jalan Tanjung Tokong", lat: 5.45, lng: 100.3 },
  { name: "Persiaran Gurney", lat: 5.44, lng: 100.31 },
  { name: "Penang Bridge", lat: 5.355, lng: 100.34 },
  { name: "Penang Bridge", lat: 5.358, lng: 100.37 },
  { name: "Jalan Perusahaan", lat: 5.39, lng: 100.38 },
  { name: "Jalan Mayang Pasir", lat: 5.318, lng: 100.292 },
  { name: "Jalan Dato Ismail Hashim", lat: 5.31, lng: 100.296 },
];

/** Our own site photos. The database saves only the number (0, 1, 2, ...), so never change the order; add new ones at the end. */
export const SITE_IMAGES = [
  "https://images.unsplash.com/photo-1541888946425-d81bb19240f5?w=900&q=70&auto=format&fit=crop",
  "https://images.unsplash.com/photo-1504307651254-35680f356dfd?w=900&q=70&auto=format&fit=crop",
  "https://images.unsplash.com/photo-1503387762-592deb58ef4e?w=900&q=70&auto=format&fit=crop",
  "https://images.unsplash.com/photo-1517089596392-fb9a9033e05b?w=900&q=70&auto=format&fit=crop",
  "https://images.unsplash.com/photo-1581094794329-c8112a89af12?w=900&q=70&auto=format&fit=crop",
];

export const SUBSCRIBER_COUNTS: Record<string, number> = {
  butterworth: 412,
  "george-town": 1288,
  macallum: 534,
  jelutong: 903,
  gelugor: 761,
  "sungai-dua": 655,
  "sungai-nibong": 842,
  queensbay: 1104,
  "bayan-baru": 1530,
  "bayan-lepas": 1987,
  "batu-maung": 389,
};

export const CURRENT_USER_ID = "u-aisyah";
export const ADMIN_USER_ID = "u-admin";

/**
 * Two sample accounts, for the parts that are not real yet: the blurred preview behind "Sign in",
 * and the admin's name on report logs. Roadblocks and announcements come from the database.
 */
export const SAMPLE_USERS: User[] = [
  {
    id: CURRENT_USER_ID,
    name: "Aisyah Rahman",
    email: "aisyah.rahman@gmail.com",
    phone: "+60 12-345 6789",
    subscriptions: ["bayan-lepas", "sungai-dua", "bayan-baru"],
    notifications: { email: true, whatsapp: true, sms: false, smartLocation: true },
  },
  {
    id: ADMIN_USER_ID,
    name: "Ops Admin",
    email: "ops.admin@mutiara.example",
    phone: "+60 4-123 4567",
    subscriptions: [],
    notifications: { email: true, whatsapp: false, sms: false, smartLocation: false },
  },
];

/** Display name for whoever filed a report, when this browser knows the account. */
export function reporterName(userId: string, users: { id: string; name: string }[]): string {
  return users.find((u) => u.id === userId)?.name ?? "Citizen";
}
