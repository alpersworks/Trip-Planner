import { TravelPace, StopCategory, LocationDetails } from "../types";

export interface TimeOption {
  value: string; // e.g., "09:00", "23:30", "24:00", "27:00"
  label: string; // e.g., "09:00", "00:00 (Gece Yarısı)", "03:00 (Ertesi Gece)"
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
  { value: "24:00", label: "00:00 (Gece Yarısı)", isNextDay: true },
  { value: "24:30", label: "00:30 (Ertesi Gece)", isNextDay: true },
  { value: "25:00", label: "01:00 (Ertesi Gece)", isNextDay: true },
  { value: "25:30", label: "01:30 (Ertesi Gece)", isNextDay: true },
  { value: "26:00", label: "02:00 (Ertesi Gece)", isNextDay: true },
  { value: "26:30", label: "02:30 (Ertesi Gece)", isNextDay: true },
  { value: "27:00", label: "03:00 (Ertesi Gece)", isNextDay: true },
  { value: "27:30", label: "03:30 (Ertesi Gece)", isNextDay: true },
  { value: "28:00", label: "04:00 (Ertesi Gece)", isNextDay: true },
  { value: "28:30", label: "04:30 (Ertesi Gece)", isNextDay: true },
  { value: "29:00", label: "05:00 (Ertesi Gece)", isNextDay: true },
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
    label: "Yavaş & Rahat",
    shortLabel: "Chill",
    desc: "Koşturmacasız, uzun kahve ve yemek molaları",
    detail: "Mekanlarda 1.5–2.5 saat rahat vakit, geniş dinlenme aralıkları",
    stopsPerHour: 0.42,
    minStops: 3,
    maxStops: 8,
  },
  {
    id: "orta",
    label: "Orta Tempo",
    shortLabel: "Dengeli",
    desc: "Klasik dengeli keşif ve düzenli yemek araları",
    detail: "Ana noktalarda 1–1.5 saat, dengeli yürüyüş ve mola düzeni",
    stopsPerHour: 0.58,
    minStops: 5,
    maxStops: 11,
  },
  {
    id: "hizli",
    label: "Hızlı Tempo",
    shortLabel: "Aktif",
    desc: "Daha çok yer, pratik öğünler, arada tatlı/dondurma",
    detail: "45–60 dk verimli ziyaretler, sokak lezzetleri ve kısa molalar",
    stopsPerHour: 0.82,
    minStops: 7,
    maxStops: 15,
  },
  {
    id: "maraton",
    label: "Çok Hızlı",
    shortLabel: "Maksimum",
    desc: "Kısa tatilde maksimum deneyim, ara sokaklar ve atıştırmalıklar",
    detail: "30–45 dk dinamik duraklar, ayaküstü tatlar ve dopdolu akış",
    stopsPerHour: 1.05,
    minStops: 9,
    maxStops: 20,
  },
];

export const STOP_CATEGORY_LABELS: Record<StopCategory, string> = {
  gezi: "Gezi & Kültür",
  yemek: "Yemek",
  atistirmalik: "Tatlı & Atıştırmalık",
  kafe: "Kahve & Mola",
  gece: "Gece Hayatı",
  etkinlik: "Etkinlik",
  sinema: "Sinema & Sahne",
  romantik: "Romantik",
  alisveris: "Çarşı & Butik",
  doga: "Park & Manzara",
};

/**
 * Converts "HH:MM" (supporting 24:00..29:00) into total minutes from 00:00 of the current day.
 */
export function parseExtendedMinutes(timeStr: string): number {
  if (!timeStr) return 9 * 60;
  const clean = timeStr.trim();
  const isExplicitNextDay =
    clean.includes("+1") ||
    clean.toLowerCase().includes("ertesi") ||
    clean.toLowerCase().includes("gece yarısı");

  const match = clean.match(/(\d{1,2}):(\d{2})/);
  if (!match) return 9 * 60;

  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);

  if (isExplicitNextDay && h < 12) {
    h += 24;
  }

  return h * 60 + m;
}

/**
 * Calculates total active duration in hours between startHour and endHour.
 * Handles extended notation ("27:00" = 03:00 next day) and prevents negative durations.
 */
export function calculateActiveHours(startHour: string, endHour: string): number {
  const startMin = parseExtendedMinutes(startHour);
  let endMin = parseExtendedMinutes(endHour);

  // If user somehow passed raw "03:00" as endHour with a morning start, treat as next day
  if (endMin <= startMin) {
    endMin += 24 * 60;
  }

  const diffHours = (endMin - startMin) / 60;
  return Math.round(diffHours * 10) / 10;
}

/**
 * Returns valid end hour options that are strictly at least 2 hours after startHour.
 */
export function getValidEndHourOptions(startHour: string): TimeOption[] {
  const startMin = parseExtendedMinutes(startHour);
  return END_HOUR_OPTIONS.filter((opt) => parseExtendedMinutes(opt.value) >= startMin + 120);
}

/**
 * Formats an extended hour string ("27:00") into a clear human label ("03:00 (Ertesi Gece)").
 */
export function formatExtendedHour(timeStr: string): string {
  const found = END_HOUR_OPTIONS.find((o) => o.value === timeStr);
  if (found) return found.label;

  const mins = parseExtendedMinutes(timeStr);
  if (mins >= 24 * 60) {
    const h = Math.floor((mins - 24 * 60) / 60);
    const m = mins % 60;
    const hStr = h < 10 ? `0${h}` : `${h}`;
    const mStr = m < 10 ? `0${m}` : `${m}`;
    return h === 0 && m === 0 ? "00:00 (Gece Yarısı)" : `${hStr}:${mStr} (Ertesi Gece)`;
  }
  return timeStr;
}

export function isOvernightEndHour(endHour: string): boolean {
  return parseExtendedMinutes(endHour) >= 24 * 60;
}

/**
 * Computes realistic target number of stops based on active hours and travel pace.
 */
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

/**
 * Calculates distance between two lat/lng points in meters using Haversine formula.
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  if (!lat1 || !lng1 || !lat2 || !lng2) return 0;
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

/**
 * Formats walking or transit estimate between two coordinates cleanly.
 */
export function formatLegEstimate(prev: LocationDetails, curr: LocationDetails): string {
  if (curr.transportFromPrev && curr.transportFromPrev.trim().length > 0) {
    return curr.transportFromPrev;
  }
  const meters = calculateDistanceMeters(prev.lat, prev.lng, curr.lat, curr.lng);
  if (meters <= 0) return "";
  if (meters < 1000) {
    const walkMin = Math.max(2, Math.round(meters / 75));
    return `~${meters} m · ${walkMin} dk yürüyüş`;
  }
  const km = (meters / 1000).toFixed(1);
  if (meters <= 2000) {
    const walkMin = Math.round(meters / 75);
    return `~${km} km · ${walkMin} dk yürüyüş`;
  }
  const transitMin = Math.max(6, Math.round(meters / 350));
  return `~${km} km · ~${transitMin} dk ulaşım`;
}
