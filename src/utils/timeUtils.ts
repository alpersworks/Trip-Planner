import { TravelPace, StopCategory, LocationDetails } from "../types";

export interface TimeOption {
  value: string; // e.g., "09:00", "23:30", "24:00", "27:00"
  label: string; // e.g., "09:00", "00:00 (Midnight)", "03:00 (Next Night)"
  isNextDay: boolean;
}

export const START_HOUR_OPTIONS: TimeOption[] = [
  "06:00", "06:30", "07:00", "07:30", "08:00", "08:30",
  "09:00", "09:30", "10:00", "10:30", "11:00", "11:30",
  "12:00", "12:30", "13:00", "14:00", "15:00", "16:00",
  "17:00", "18:00", "19:00", "20:00",
].map((t) => ({ value: t, label: t, isNextDay: false }));

export const END_HOUR_OPTIONS: TimeOption[] = [
  { value: "15:00", label: "15:00", isNextDay: false },
  { value: "16:00", label: "16:00", isNextDay: false },
  { value: "17:00", label: "17:00", isNextDay: false },
  { value: "18:00", label: "18:00", isNextDay: false },
  { value: "19:00", label: "19:00", isNextDay: false },
  { value: "20:00", label: "20:00", isNextDay: false },
  { value: "21:00", label: "21:00", isNextDay: false },
  { value: "22:00", label: "22:00", isNextDay: false },
  { value: "22:30", label: "22:30", isNextDay: false },
  { value: "23:00", label: "23:00", isNextDay: false },
  { value: "23:30", label: "23:30", isNextDay: false },
  { value: "24:00", label: "00:00 (Midnight)", isNextDay: true },
  { value: "24:30", label: "00:30 (Next Night)", isNextDay: true },
  { value: "25:00", label: "01:00 (Next Night)", isNextDay: true },
  { value: "25:30", label: "01:30 (Next Night)", isNextDay: true },
  { value: "26:00", label: "02:00 (Next Night)", isNextDay: true },
  { value: "26:30", label: "02:30 (Next Night)", isNextDay: true },
  { value: "27:00", label: "03:00 (Next Night)", isNextDay: true },
  { value: "27:30", label: "03:30 (Next Night)", isNextDay: true },
  { value: "28:00", label: "04:00 (Next Night)", isNextDay: true },
  { value: "28:30", label: "04:30 (Next Night)", isNextDay: true },
  { value: "29:00", label: "05:00 (Next Night)", isNextDay: true },
];

export interface PaceMeta {
  id: TravelPace;
  label: string;
  shortLabel: string;
  desc: string;
  detail: string;
  stopsPerHour: number;
  minStops: number;
  maxStops: number;
}

export const PACE_OPTIONS: PaceMeta[] = [
  {
    id: "yavas",
    label: "Slow & Relaxed",
    shortLabel: "Chill",
    desc: "Unhurried exploration with long coffee & dining breaks",
    detail: "1.5–2.5 hrs per venue with generous breathing room",
    stopsPerHour: 0.42,
    minStops: 3,
    maxStops: 8,
  },
  {
    id: "orta",
    label: "Balanced Pace",
    shortLabel: "Balanced",
    desc: "Classic exploration mixed with regular sit-down meals",
    detail: "1–1.5 hrs at major spots with steady walking flow",
    stopsPerHour: 0.58,
    minStops: 5,
    maxStops: 11,
  },
  {
    id: "hizli",
    label: "Fast Pace",
    shortLabel: "Active",
    desc: "More highlights, efficient meals & quick street treats",
    detail: "45–60 min focused visits, bakeries & short breaks",
    stopsPerHour: 0.82,
    minStops: 7,
    maxStops: 15,
  },
  {
    id: "maraton",
    label: "Maximum Explorer",
    shortLabel: "Marathon",
    desc: "Pack the most into a short trip with side streets & bites",
    detail: "30–45 min dynamic stops, grab-and-go bites & full flow",
    stopsPerHour: 1.05,
    minStops: 9,
    maxStops: 20,
  },
];

export const STOP_CATEGORY_LABELS: Record<StopCategory, string> = {
  gezi: "Sightseeing & Culture",
  yemek: "Dining",
  atistirmalik: "Sweets & Street Food",
  kafe: "Coffee & Break",
  gece: "Nightlife",
  etkinlik: "Event",
  sinema: "Cinema & Arts",
  romantik: "Romantic",
  alisveris: "Shopping & Boutiques",
  doga: "Parks & Views",
};

export function parseExtendedMinutes(timeStr: string): number {
  if (!timeStr) return 9 * 60;
  const clean = timeStr.trim();
  const lower = clean.toLowerCase();
  const isExplicitNextDay =
    clean.includes("+1") ||
    lower.includes("next") ||
    lower.includes("midnight") ||
    lower.includes("ertesi") ||
    lower.includes("gece yarısı");

  const match = clean.match(/(\d{1,2}):(\d{2})/);
  if (!match) return 9 * 60;

  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);

  if (isExplicitNextDay && h < 12) {
    h += 24;
  }

  return h * 60 + m;
}

export function calculateActiveHours(startHour: string, endHour: string): number {
  const startMin = parseExtendedMinutes(startHour);
  let endMin = parseExtendedMinutes(endHour);

  if (endMin <= startMin) {
    endMin += 24 * 60;
  }

  const diffHours = (endMin - startMin) / 60;
  return Math.round(diffHours * 10) / 10;
}

export function getValidEndHourOptions(startHour: string): TimeOption[] {
  const startMin = parseExtendedMinutes(startHour);
  return END_HOUR_OPTIONS.filter((opt) => parseExtendedMinutes(opt.value) >= startMin + 120);
}

export function formatExtendedHour(timeStr: string): string {
  const found = END_HOUR_OPTIONS.find((o) => o.value === timeStr);
  if (found) return found.label;

  const mins = parseExtendedMinutes(timeStr);
  if (mins >= 24 * 60) {
    const h = Math.floor((mins - 24 * 60) / 60);
    const m = mins % 60;
    const hStr = h < 10 ? `0${h}` : `${h}`;
    const mStr = m < 10 ? `0${m}` : `${m}`;
    return h === 0 && m === 0 ? "00:00 (Midnight)" : `${hStr}:${mStr} (Next Night)`;
  }
  return timeStr;
}

export function isOvernightEndHour(endHour: string): boolean {
  return parseExtendedMinutes(endHour) >= 24 * 60;
}

export function calculateTargetLocationsForPace(
  startHour: string,
  endHour: string,
  pace: TravelPace
): number {
  const activeHours = calculateActiveHours(startHour, endHour);
  const meta = PACE_OPTIONS.find((p) => p.id === pace) || PACE_OPTIONS[1];
  const raw = Math.round(activeHours * meta.stopsPerHour);
  return Math.max(meta.minStops, Math.min(meta.maxStops, raw));
}

export function isValidCoord(lat?: number, lng?: number): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0)
  );
}

export function sortLocationsChronologically(
  locations: LocationDetails[],
  dayStartHour: string = "09:00"
): LocationDetails[] {
  const dayStartMin = parseExtendedMinutes(dayStartHour || "09:00");
  return locations
    .map((loc, idx) => {
      const timeStr = String(loc.suggestedTime || "");
      const startMatch = timeStr.match(/(\d{1,2}):(\d{2})/);
      let sortKey = dayStartMin + idx * 60;
      if (startMatch) {
        const h = parseInt(startMatch[1], 10);
        const m = parseInt(startMatch[2], 10);
        let minutes = h * 60 + m;
        if (loc.isNextDay && minutes < 12 * 60) {
          minutes += 24 * 60;
        } else if (minutes < dayStartMin - 30) {
          minutes += 24 * 60;
        }
        sortKey = minutes;
      }
      return { loc, sortKey, idx };
    })
    .sort((a, b) => a.sortKey - b.sortKey || a.idx - b.idx)
    .map((item) => item.loc);
}

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  if (!isValidCoord(lat1, lng1) || !isValidCoord(lat2, lng2)) return 0;
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function formatLegEstimate(prev: LocationDetails, curr: LocationDetails): string {
  if (curr.transportFromPrev && curr.transportFromPrev.trim().length > 0) {
    return curr.transportFromPrev;
  }
  const meters = calculateDistanceMeters(prev.lat, prev.lng, curr.lat, curr.lng);
  if (meters <= 0) return "";
  if (meters < 1000) {
    const walkMin = Math.max(2, Math.round(meters / 75));
    return `~${meters} m · ${walkMin} min walk`;
  }
  const km = (meters / 1000).toFixed(1);
  if (meters <= 2000) {
    const walkMin = Math.round(meters / 75);
    return `~${km} km · ${walkMin} min walk`;
  }
  const transitMin = Math.max(6, Math.round(meters / 350));
  return `~${km} km · ~${transitMin} min transit`;
}
