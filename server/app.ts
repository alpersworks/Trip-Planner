import express from "express";
import dotenv from "dotenv";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import {
  fetchFreeNearbyFromOSM,
  fetchFreePlaceGuide,
  searchLocationsFromPhoton,
  enrichLocationsWithOpeningHours,
  enrichItineraryDaysWithOpeningHours,
} from "./freeData.js";
import { TtlCache, createRateLimiter } from "./cacheAndLimits.js";

if (!process.env.VERCEL) {
  dotenv.config();
}

const app = express();

app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));

function getApiKey(): string | undefined {
  return process.env.GEMINI_API_KEY || process.env.Gemini_API_Key;
}

// Lightweight health check endpoint for verifying deployments
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    hasApiKey: Boolean(getApiKey()),
  });
});

// Per-IP sliding-window rate limiters to protect free-tier quota on public deployments
const heavyLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 15,
  message: "Too many itinerary requests in a short window. Please wait a few minutes and try again.",
});
const interactiveLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 35,
});
const openDataLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 80,
});

// Bounded server-side TTL caches (dramatically reduces API quota consumption across visitors)
const insightsCache = new TtlCache<any>(100, 12 * 60 * 60 * 1000); // 12 hours
const placeGuideCache = new TtlCache<any>(200, 24 * 60 * 60 * 1000); // 24 hours
const nearbyCache = new TtlCache<any>(250, 6 * 60 * 60 * 1000); // 6 hours
const researchCache = new TtlCache<any>(150, 12 * 60 * 60 * 1000); // 12 hours
const itineraryCache = new TtlCache<any>(60, 6 * 60 * 60 * 1000); // 6 hours
const modifyDayCache = new TtlCache<any>(150, 30 * 60 * 1000); // 30 minutes
const locationSearchCache = new TtlCache<string[]>(500, 24 * 60 * 60 * 1000); // 24 hours

// Free live location autocomplete (cities & districts worldwide via Komoot Photon / OpenStreetMap)
app.get("/api/locations/search", openDataLimiter, async (req, res) => {
  try {
    const q = sanitizeText(req.query?.q, 80);
    const type = req.query?.type === "district" ? "district" : "city";
    const country = sanitizeText(req.query?.country, 80);
    const city = sanitizeText(req.query?.city, 80);

    if (q.length < 2) {
      return res.json({ results: [] });
    }

    const cacheKey = `${type}|${country}|${city}|${q}`.toLowerCase();
    const cached = locationSearchCache.get(cacheKey);
    if (cached) {
      return res.json({ results: cached });
    }

    const results = await searchLocationsFromPhoton({ query: q, type, country, city });
    locationSearchCache.set(cacheKey, results);
    return res.json({ results });
  } catch (err) {
    console.warn("Location search error:", err);
    return res.json({ results: [] });
  }
});

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

// Shared Gemini client with required telemetry header
function getGeminiClient() {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error("API key is not configured. Please check the GEMINI_API_KEY environment variable.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function parseRetryDelayMs(errStr: string): number {
  const secMatch = errStr.match(/retry(?:Delay| in)[^0-9]*(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch) {
    const ms = Math.ceil(parseFloat(secMatch[1]) * 1000);
    return Math.max(1500, Math.min(6000, ms));
  }
  return 2800;
}

// Prioritize high-quota low-latency flash-lite first, with gemini-4-hydrogen as fallback and a generous abort timeout
async function generateContentWithRetry(
  prompt: string,
  config: Record<string, any> = {},
  options: { timeoutMs?: number; label?: string; maxRounds?: number } = {}
) {
  const ai = getGeminiClient();
  const models = ["gemini-3.1-flash-lite", "gemini-4-hydrogen"];
  const timeoutMs = options.timeoutMs ?? 45_000;
  const label = options.label ?? "gemini";
  const maxRounds = options.maxRounds ?? 1;
  const unavailableModels = new Set<string>();
  const timedOutModels = new Set<string>();
  let lastError: any = null;

  // Up to maxRounds passes across available models so a brief RPM burst or single slow model recovers automatically
  for (let round = 1; round <= maxRounds; round++) {
    let sawRateLimit = false;
    let suggestedDelayMs = 2800;

    for (const modelName of models) {
      if (unavailableModels.has(modelName) || timedOutModels.has(modelName)) continue;

      const attemptStartedAt = Date.now();
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(new Error(`Timed out after ${timeoutMs}ms`)),
        timeoutMs
      );

      try {
        const effectiveConfig: Record<string, any> = {
          ...config,
          abortSignal: controller.signal,
        };
        if (!effectiveConfig.thinkingConfig) {
          if (modelName === "gemini-4-hydrogen") {
            effectiveConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
          } else if (modelName === "gemini-3.1-flash-lite") {
            effectiveConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
          }
        }
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: effectiveConfig,
        });
        if (response && response.text) {
          console.info(`[Route Service] ${label} ${modelName} ok in ${Date.now() - attemptStartedAt}ms`);
          return response;
        }
      } catch (err: any) {
        lastError = err;
        const elapsedMs = Date.now() - attemptStartedAt;
        const errStr = String(err?.message || err);
        const isTimeout =
          controller.signal.aborted ||
          err?.name === "AbortError" ||
          /timed out|timeout|abort/i.test(errStr);

        if (isTimeout) {
          console.warn(
            `[Route Service] ${label} ${modelName} round ${round} timed out after ${elapsedMs}ms — trying next model`
          );
          timedOutModels.add(modelName);
          continue;
        }

        console.warn(`[Route Service] ${label} ${modelName} round ${round} error (${elapsedMs}ms):`, errStr.slice(0, 220));

        if (
          errStr.includes("401") ||
          errStr.includes("403") ||
          errStr.includes("UNAUTHENTICATED") ||
          errStr.includes("API_KEY_INVALID") ||
          errStr.includes("PERMISSION_DENIED")
        ) {
          throw new Error("API key verification failed. Please check the GEMINI_API_KEY environment variable.");
        }
        if (errStr.includes("404") || errStr.includes("NOT_FOUND")) {
          unavailableModels.add(modelName);
          continue;
        }
        if (errStr.includes("429") || errStr.includes("RESOURCE_EXHAUSTED")) {
          sawRateLimit = true;
          suggestedDelayMs = Math.min(suggestedDelayMs, parseRetryDelayMs(errStr));
          // Immediately try next model (different model = separate RPM quota)
          continue;
        }
      } finally {
        clearTimeout(timeoutId);
      }
    }

    const remainingRunnable = models.filter(
      (m) => !unavailableModels.has(m) && !timedOutModels.has(m)
    );
    if (remainingRunnable.length === 0) {
      break;
    }

    if (round < maxRounds) {
      const waitMs = sawRateLimit ? suggestedDelayMs : 1200;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  if (timedOutModels.size > 0 && timedOutModels.size + unavailableModels.size >= models.length) {
    throw new Error(
      "The route generator took too long to respond. Please try again — or try fewer days or a lighter pace."
    );
  }

  const msg = String(lastError?.message || "");
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
    throw new Error("Temporary free-tier rate limit reached. Please wait a few seconds and try again.");
  }
  if (
    msg.includes("401") ||
    msg.includes("403") ||
    msg.includes("UNAUTHENTICATED") ||
    msg.includes("API_KEY_INVALID") ||
    msg.includes("PERMISSION_DENIED")
  ) {
    throw new Error("API key verification failed. Please check the GEMINI_API_KEY environment variable.");
  }
  throw lastError || new Error("The service is temporarily unavailable. Please try again.");
}

// Extract unique clickable external web sources from Search Grounding metadata
function extractGroundingSources(response: any): { title: string; uri: string }[] {
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];

  const seen = new Set<string>();
  const sources: { title: string; uri: string }[] = [];

  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (uri && typeof uri === "string" && !seen.has(uri)) {
      seen.add(uri);
      let cleanTitle = title;
      if (!cleanTitle) {
        try {
          cleanTitle = new URL(uri).hostname.replace(/^www\./, "");
        } catch {
          cleanTitle = "External Source";
        }
      }
      sources.push({ title: cleanTitle, uri });
    }
  }
  return sources.slice(0, 10);
}

// Robust JSON extractor for responses returned alongside googleSearch grounding
function extractJsonFromText(rawText: string): any {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Could not parse structured data from the response.");
  }
}

// Extended hour helpers (supports 24:00 = 00:00 midnight through 29:00 = 05:00 next morning)
function parseExtendedMinutes(timeStr: string): number {
  if (!timeStr) return 9 * 60;
  const clean = String(timeStr).trim();
  const isExplicitNextDay =
    clean.includes("+1") ||
    clean.toLowerCase().includes("next") ||
    clean.toLowerCase().includes("midnight") ||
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

function formatExtendedHourLabel(timeStr: string): string {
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

function calculateActiveHours(startHour: string, endHour: string): number {
  const startMin = parseExtendedMinutes(startHour);
  let endMin = parseExtendedMinutes(endHour);
  if (endMin <= startMin) {
    endMin += 24 * 60;
  }
  return Math.round(((endMin - startMin) / 60) * 10) / 10;
}

function getPaceRules(pace: string) {
  switch (pace) {
    case "yavas":
      return {
        label: "Relaxed (Slow & Easy)",
        stopsPerHour: 0.42,
        minStops: 3,
        maxStops: 8,
        instruction:
          "PACE IS RELAXED (Chill): The traveler does not want to rush. Allow 1.5–2.5 hours at major spots, unhurried breakfasts, and generous coffee/meal breaks. Keep walks short and restorative so the day flows effortlessly.",
      };
    case "hizli":
      return {
        label: "Fast-Paced (Active Explorer)",
        stopsPerHour: 0.82,
        minStops: 7,
        maxStops: 15,
        instruction:
          "PACE IS FAST (Active Explorer): The traveler wants to see and experience a lot efficiently. Spend 45–60 minutes at typical highlights and keep meals quick and practical (30–45 min). Beyond main meals, weave in 15–30 min mini-stops like gelato shops, local bakeries, street food, quick specialty coffee, and scenic photo viewpoints.",
      };
    case "maraton":
      return {
        label: "Packed (Maximum Coverage)",
        stopsPerHour: 1.05,
        minStops: 9,
        maxStops: 20,
        instruction:
          "PACE IS PACKED (Maximum Coverage): The trip is short and the traveler wants maximum sights, streets, and flavors! Keep stop durations brisk and efficient (30–45 min), favor street food, iconic bakeries/gelato, historic arcades, scenic alleys, and viewpoints chained smoothly together. On late-night days, include authentic nightlife venues and late-night eats.",
      };
    case "orta":
    default:
      return {
        label: "Balanced (Classic)",
        stopsPerHour: 0.58,
        minStops: 5,
        maxStops: 11,
        instruction:
          "PACE IS BALANCED: Classic well-paced rhythm. Allow 1–1.5 hours for major landmarks, proper lunch and dinner stops, plus 1–2 enjoyable coffee or dessert breaks in between.",
      };
  }
}

// Chronological sorting relative to dayStartHour so 23:30 -> 00:30 -> 02:30 stays in exact logical order
function normalizeDayLocations(
  locations: any[],
  dayStartHour: string,
  fallbackCity: string,
  fallbackCountry: string
) {
  const dayStartMin = parseExtendedMinutes(dayStartHour || "09:00");

  const enriched = (locations || []).map((loc: any, originalIdx: number) => {
    const timeStr = String(loc.suggestedTime || "");
    const startMatch = timeStr.match(/(\d{1,2}):(\d{2})/);
    let sortKey = dayStartMin + originalIdx * 60;
    let isNextDay = Boolean(loc.isNextDay);

    if (startMatch) {
      const h = parseInt(startMatch[1], 10);
      const m = parseInt(startMatch[2], 10);
      let minutes = h * 60 + m;

      if (minutes < dayStartMin - 30) {
        minutes += 24 * 60;
        isNextDay = true;
      } else if (minutes >= 24 * 60) {
        isNextDay = true;
      }
      sortKey = minutes;
    }

    const cleanTime = timeStr.replace(/(\d{2}):(\d{2})/g, (_m, hh, mm) => {
      const hNum = parseInt(hh, 10);
      if (hNum >= 24) {
        const wrapped = hNum - 24;
        return `${wrapped < 10 ? "0" : ""}${wrapped}:${mm}`;
      }
      return `${hh}:${mm}`;
    });

    return {
      ...loc,
      suggestedTime: cleanTime || loc.suggestedTime || "Flexible",
      address: loc.address || `${loc.name}, ${fallbackCity}, ${fallbackCountry}`,
      extraPlaces: Array.isArray(loc.extraPlaces) ? loc.extraPlaces : [],
      category: loc.category || "gezi",
      isNextDay,
      _sortKey: sortKey,
    };
  });

  enriched.sort((a: any, b: any) => a._sortKey - b._sortKey);
  return enriched.map(({ _sortKey, ...rest }: any) => rest);
}

function addDaysToIsoDate(isoDate: string, offset: number): string | undefined {
  if (!isoDate) return undefined;
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (isNaN(d.getTime())) return undefined;
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().split("T")[0];
}

function parseWallClockMinutes(isoDate: string, timeStr: string): number | null {
  const dateMatch = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = String(timeStr || "").match(/^(\d{1,2}):(\d{2})/);
  if (!dateMatch || !timeMatch) return null;
  const ms = Date.UTC(
    parseInt(dateMatch[1], 10),
    parseInt(dateMatch[2], 10) - 1,
    parseInt(dateMatch[3], 10),
    parseInt(timeMatch[1], 10),
    parseInt(timeMatch[2], 10)
  );
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 60000);
}

function formatMinutesAsExtendedHour(mins: number): string {
  const rounded = Math.max(6 * 60, Math.min(29 * 60, Math.round(mins / 30) * 30));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return `${h < 10 ? "0" : ""}${h}:${m < 10 ? "0" : ""}${m}`;
}

function calculateServerFlightSchedule(params: {
  arrivalDate: string;
  arrivalTime: string;
  departureDate: string;
  departureTime: string;
  globalStartHour: string;
  globalEndHour: string;
}): {
  totalHours: number;
  availableHours: number;
  dayWindows: { dayNumber: number; startHour: string; endHour: string }[];
} | null {
  const { arrivalDate, arrivalTime, departureDate, departureTime, globalStartHour, globalEndHour } = params;
  const arrivalMin = parseWallClockMinutes(arrivalDate, arrivalTime);
  const departureMin = parseWallClockMinutes(departureDate, departureTime);
  const day0MidnightMin = parseWallClockMinutes(arrivalDate, "00:00");
  if (arrivalMin === null || departureMin === null || day0MidnightMin === null) return null;

  const diffMin = departureMin - arrivalMin;
  if (diffMin <= 0) return null;

  const totalHours = Math.round(diffMin / 60);
  const availableHours = Math.max(2, Math.round(((diffMin - 270) / 60) * 10) / 10);

  const startMinOfDay = parseExtendedMinutes(globalStartHour || "09:00");
  let endMinOfDay = parseExtendedMinutes(globalEndHour || "23:00");
  if (endMinOfDay <= startMinOfDay) {
    endMinOfDay += 1440;
  }

  const departureBufferMin = diffMin > 8 * 60 ? 210 : diffMin > 4 * 60 ? 90 : 0;
  const usableEndMin = departureMin - departureBufferMin;

  const dayWindows: { dayNumber: number; startHour: string; endHour: string }[] = [];
  let prevDayEndMin = arrivalMin;

  for (let k = 0; k < 14; k++) {
    const dayBaseMin = day0MidnightMin + k * 1440;
    const plannedStart = dayBaseMin + startMinOfDay;
    const plannedEnd = dayBaseMin + endMinOfDay;

    if (k === 0) {
      const day1ActualEndMin = Math.min(plannedEnd, departureMin);
      const day1EndHour =
        plannedEnd > departureMin
          ? formatMinutesAsExtendedHour(Math.max(startMinOfDay + 120, day1ActualEndMin - dayBaseMin))
          : globalEndHour;
      dayWindows.push({ dayNumber: 1, startHour: globalStartHour, endHour: day1EndHour });
      prevDayEndMin = Math.min(dayBaseMin + parseExtendedMinutes(day1EndHour), departureMin);
      continue;
    }

    const restStartMin = prevDayEndMin > dayBaseMin ? prevDayEndMin + 360 : plannedStart;
    const effectiveStart = Math.max(plannedStart, restStartMin);
    const effectiveEnd = Math.min(plannedEnd, usableEndMin);

    if (effectiveEnd - effectiveStart < 120) {
      break;
    }

    const dayStartHour =
      effectiveStart > plannedStart
        ? formatMinutesAsExtendedHour(Math.min(20 * 60, effectiveStart - dayBaseMin))
        : globalStartHour;

    const dayEndHour =
      plannedEnd > usableEndMin
        ? formatMinutesAsExtendedHour(
            Math.max(parseExtendedMinutes(dayStartHour) + 120, effectiveEnd - dayBaseMin)
          )
        : globalEndHour;

    dayWindows.push({ dayNumber: k + 1, startHour: dayStartHour, endHour: dayEndHour });
    prevDayEndMin = dayBaseMin + parseExtendedMinutes(dayEndHour);
  }

  return { totalHours, availableHours, dayWindows };
}

// 1. Generate Itinerary Endpoint
app.post("/api/generate-itinerary", heavyLimiter, async (req, res) => {
  const reqStartedAt = Date.now();
  try {
    const country = sanitizeText(req.body?.country, 80);
    const cities = sanitizeText(req.body?.cities, 120);
    const districts = sanitizeText(req.body?.districts, 120);
    const accommodation = sanitizeText(req.body?.accommodation, 140);
    const travelStyle = sanitizeText(req.body?.travelStyle, 140);
    const {
      arrivalDate,
      arrivalTime,
      departureDate,
      departureTime,
      planType,
      daysCount,
      travelStyles,
      pace = "orta",
      globalStartHour = "09:00",
      globalEndHour = "23:00",
      customizeDayHours = false,
      dayHours = [],
    } = req.body;

    if (!country || !cities) {
      return res.status(400).json({ error: "Country and city are required." });
    }

    const itineraryCacheKey = JSON.stringify({
      lang: "en-v6",
      country: country.toLowerCase(),
      cities: cities.toLowerCase(),
      districts: districts.toLowerCase(),
      accommodation: accommodation.toLowerCase(),
      arrivalDate,
      arrivalTime,
      departureDate,
      departureTime,
      planType,
      daysCount,
      travelStyle,
      travelStyles: Array.isArray(travelStyles) ? travelStyles : [],
      pace,
      globalStartHour,
      globalEndHour,
      customizeDayHours,
      dayHours,
    });
    const cachedItinerary = itineraryCache.get(itineraryCacheKey);
    if (cachedItinerary) {
      return res.json(cachedItinerary);
    }

    const paceRules = getPaceRules(pace);

    let totalDays = Math.max(1, Math.min(14, Math.round(Number(daysCount) || 3)));
    let computedTotalHours = totalDays * 24;
    let computedAvailableHours = totalDays * 10;
    let flightDayWindows: { dayNumber: number; startHour: string; endHour: string }[] = [];

    if (arrivalDate && departureDate && arrivalTime && departureTime) {
      const flightSchedule = calculateServerFlightSchedule({
        arrivalDate,
        arrivalTime,
        departureDate,
        departureTime,
        globalStartHour,
        globalEndHour,
      });
      if (flightSchedule) {
        computedTotalHours = flightSchedule.totalHours;
        computedAvailableHours = flightSchedule.availableHours;
        if (planType === "flights") {
          totalDays = Math.max(1, Math.min(14, flightSchedule.dayWindows.length));
          flightDayWindows = flightSchedule.dayWindows;
        }
      }
    }

    const maxStopsPerDayForTripLength =
      totalDays >= 8
        ? Math.min(paceRules.maxStops, 6)
        : totalDays >= 5
        ? Math.min(paceRules.maxStops, 8)
        : Math.min(paceRules.maxStops, 16);

    const dayHoursArray = Array.isArray(dayHours) ? dayHours : [];
    const daySpecs = Array.from({ length: totalDays }).map((_, i) => {
      const dayNumber = i + 1;
      const custom = customizeDayHours
        ? dayHoursArray.find((h: any) => h?.dayNumber === dayNumber)
        : null;
      const flightWindow = flightDayWindows.find((w) => w.dayNumber === dayNumber);
      const startHour = custom?.startHour || flightWindow?.startHour || globalStartHour || "09:00";
      const endHour = custom?.endHour || flightWindow?.endHour || globalEndHour || "23:00";
      const dayCity = sanitizeText(custom?.city, 80);
      const dayDistrict = sanitizeText(custom?.district, 120);
      const activeHours = calculateActiveHours(startHour, endHour);
      const startMin = parseExtendedMinutes(startHour);
      let endMin = parseExtendedMinutes(endHour);
      if (endMin <= startMin) {
        endMin += 24 * 60;
      }
      const isOvernight = endMin >= 24 * 60;
      const endHourLabel = formatExtendedHourLabel(endHour);
      const rawTarget = Math.round(activeHours * paceRules.stopsPerHour);
      const scaledMin = Math.max(
        3,
        Math.min(paceRules.minStops, Math.ceil(activeHours * Math.max(0.42, paceRules.stopsPerHour * 0.72)))
      );
      const targetStops = Math.max(
        Math.min(scaledMin, maxStopsPerDayForTripLength),
        Math.min(maxStopsPerDayForTripLength, rawTarget)
      );
      const minRequiredStops = Math.max(3, Math.min(targetStops, Math.round(targetStops * 0.8)));

      const periods: string[] = [];
      if (startMin < 12 * 60) periods.push("Morning");
      if (startMin < 17 * 60 && endMin > 12 * 60) periods.push("Afternoon");
      if (endMin > 17 * 60) periods.push("Evening");
      if (isOvernight) periods.push(`Late Night (00:00–${endHourLabel})`);

      const dateStr = addDaysToIsoDate(arrivalDate, i);

      return {
        dayNumber,
        date: dateStr,
        city: dayCity || undefined,
        district: dayDistrict || undefined,
        startHour,
        endHour,
        endHourLabel,
        activeHours,
        isOvernight,
        targetStops,
        minRequiredStops,
        periods,
      };
    });

    const formatDaySpecsText = (specs: typeof daySpecs) =>
      specs
        .map((d) => {
          const locScope =
            d.city || d.district
              ? ` | ASSIGNED LOCATION: ${[d.district, d.city || cities].filter(Boolean).join(", ")}`
              : "";
          return `- Day ${d.dayNumber}${d.date ? ` (${d.date})` : ""}${locScope}: Start ${d.startHour} → End ${d.endHourLabel} (${d.activeHours} active hours) | REQUIRED: ${d.minRequiredStops}–${d.targetStops} stops covering ALL active periods (${d.periods.join(" → ")}) with no multi-hour gaps${
            d.isOvernight
              ? " | LATE-NIGHT CONTINUATION: Hours past 00:00 continue this same evening; plan genuinely late-open venues"
              : ""
          }`;
        })
        .join("\n");

    const buildItineraryPrompt = (
      specs: typeof daySpecs,
      alreadyPlannedNames: string[] = [],
      includeInsights = false
    ) => {
      const dayNumbersList = specs.map((d) => d.dayNumber).join(", ");
      const conciseRule =
        "- Keep each stop's description, anecdote, and practicalTip concise (1 crisp sentence, ~12–16 words), NEVER cut the number of stops short — you MUST meet every day's REQUIRED stop count and span from startHour all the way to endHourLabel with no empty 2+ hour gaps.";
      const avoidDuplicatesRule =
        alreadyPlannedNames.length > 0
          ? `- DO NOT REPEAT THESE ALREADY-PLANNED STOPS: ${alreadyPlannedNames.slice(0, 80).join(", ")}.`
          : "";
      const insightsInstruction = includeInsights
        ? `
      ### DESTINATION INSIGHTS ("insights" object):
      - 2–3 real seasonal events/exhibitions/markets in ${cities}, ${country}${
            arrivalDate && departureDate ? ` (${arrivalDate}–${departureDate})` : ""
          }.
      - 1 crisp sentence each for "transportSummary" and "weatherOrSeasonNote", plus 3 concise "localTips".`
        : "";

      return `
      You are an experienced local travel planner who designs practical, walkable city routes.

      ### CRITICAL DAY COUNT & STOP DENSITY:
      - Output EXACTLY ${specs.length} day objects in "days" for dayNumber(s): [${dayNumbersList}]. Never omit any day.
      ${conciseRule}
      ${avoidDuplicatesRule}

      ### Trip Details:
      - Destination: ${cities}, ${country}${districts ? ` | Focus: ${districts}` : ""}
      - Dates: ${arrivalDate || "Flexible"} (${arrivalTime || ""}) → ${departureDate || "Flexible"} (${departureTime || ""})
      - Accommodation: ${accommodation || "Central"}
      - Mode: ${planType === "flights" ? "Match net time between flights" : `${totalDays}-day itinerary`}
      - Themes: ${travelStyle || "General Highlights"}${
        Array.isArray(travelStyles) && travelStyles.length > 0 ? ` (${travelStyles.join(" → ")})` : ""
      }
      - Pace: ${paceRules.label} — ${paceRules.instruction}

      ### DAY SCHEDULE & LATE-NIGHT RULES:
      ${formatDaySpecsText(specs)}
      1. Flow strictly forward from each day's start hour to endHourLabel. Never leave empty 2+ hour gaps; fill long/packed days (even in smaller cities) by weaving together landmarks, historic streets/bazaars, museums, viewpoints, local eateries, bakeries/cafés, waterfronts/parks, and evening/late-night bars, meyhanes, or 24h diners.
      2. Never place venues outside real opening hours (no daytime shops/museums/standard cafés at 23:00–05:00).
      3. Post-00:00 hours ("Midnight" / "Next Night") continue that SAME evening: mark "isNextDay": true and schedule only genuinely 24/7 diners/street food, late-night bars/clubs (open until 03:00–05:00), or open-access landmarks/promenades/viewpoints.
      4. Fill "openingHours" honestly (e.g. "09:00-19:00", "24/7", "18:00-04:00", or "Unknown" if unsure).
      5. In flight mode, factor +1h landing buffer on Day 1 and -3.5h departure buffer on the final day when sensible.

      ### ROUTE & GEOGRAPHY:
      - Include realistic meals (lunch/dinner) and quick coffee/snack breaks appropriate to pace, chained in logical walking/short-transit order with "transportFromPrev" ("Start of day" for stop #1).
      ${
        specs.some((s) => s.city || s.district)
          ? `- STRICT PER-DAY BOUNDARY: Keep all stops strictly inside each day's ASSIGNED LOCATION (${country}).`
          : districts
          ? `- STRICT BOUNDARY: Keep all stops inside or within easy walk of "${districts}" (${cities}, ${country}).`
          : `- STRICT BOUNDARY: Keep all stops in "${cities}, ${country}".`
      }
      ${
        totalDays >= 2 && !districts && !specs.some((s) => s.district)
          ? `- REGIONAL DIVERSITY: Dedicate each day to a distinct quarter/side of the city (e.g., Istanbul: European + Anatolian/Kadıköy/Üsküdar; NYC: Manhattan + Brooklyn; London: Central/West + East/South Bank).`
          : ""
      }
      ${accommodation ? `- Start each day near or easily reached from "${accommodation}".` : ""}
      - Use ONLY real existing venues with accurate lat/lng and street addresses. Meet the REQUIRED stop count for every day.
      ${insightsInstruction}

      Write all text in crisp English. For "category", use ONLY one of: gezi, yemek, atistirmalik, kafe, gece, etkinlik, sinema, romantik, alisveris, doga.
    `;
    };

    const buildItinerarySchema = (
      expectedDaysCount: number,
      includeInsights: boolean,
      minStopsPerDay = 3
    ) => {
      const properties: Record<string, any> = {
        totalHours: { type: Type.NUMBER },
        availableHours: { type: Type.NUMBER },
        days: {
          type: Type.ARRAY,
          minItems: String(expectedDaysCount),
          maxItems: String(expectedDaysCount),
          items: {
            type: Type.OBJECT,
            properties: {
              dayNumber: { type: Type.INTEGER },
              title: { type: Type.STRING, description: "Short, evocative English title for the day" },
              color: {
                type: Type.STRING,
                description: "Only one of: blue, emerald, amber, rose, indigo, purple, cyan, violet",
              },
              locations: {
                type: Type.ARRAY,
                minItems: String(Math.max(3, minStopsPerDay)),
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                    anecdote: { type: Type.STRING, description: "Short local story or interesting detail in English" },
                    duration: { type: Type.STRING, description: "e.g., 45 min, 1.5 hrs, 20 min" },
                    lat: { type: Type.NUMBER },
                    lng: { type: Type.NUMBER },
                    suggestedTime: { type: Type.STRING, description: "24-hour range, e.g., 09:30 - 10:30 or 01:00 - 02:30" },
                    address: { type: Type.STRING },
                    category: {
                      type: Type.STRING,
                      description:
                        "Must be one of these exact keys: gezi, yemek, atistirmalik, kafe, gece, etkinlik, sinema, romantik, alisveris, doga",
                    },
                    practicalTip: { type: Type.STRING, description: "Practical visiting, booking, or ordering tip in English" },
                    transportFromPrev: { type: Type.STRING, description: "Transit from previous stop (use 'Start of day' for stop #1)" },
                    openingHours: {
                      type: Type.STRING,
                      description: "Known opening hours in 24h format (e.g., '09:00-21:00', '24/7', '18:00-04:00') or 'Unknown' if uncertain",
                    },
                    isNextDay: { type: Type.BOOLEAN, description: "true if the stop takes place past 00:00 midnight" },
                    extraPlaces: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: "2 notable nearby spots to glance at along the way",
                    },
                  },
                  required: [
                    "name",
                    "description",
                    "anecdote",
                    "duration",
                    "lat",
                    "lng",
                    "suggestedTime",
                    "address",
                    "category",
                    "practicalTip",
                    "transportFromPrev",
                    "isNextDay",
                  ],
                },
              },
            },
            required: ["dayNumber", "title", "color", "locations"],
          },
        },
      };

      const required = ["totalHours", "availableHours", "days"];

      if (includeInsights) {
        properties.insights = {
          type: Type.OBJECT,
          properties: {
            events: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  dateRange: { type: Type.STRING },
                  venue: { type: Type.STRING },
                  category: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ["name", "dateRange", "venue", "category", "description"],
              },
            },
            transportSummary: { type: Type.STRING },
            weatherOrSeasonNote: { type: Type.STRING },
            localTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ["events", "transportSummary", "weatherOrSeasonNote", "localTips"],
        };
        required.push("insights");
      }

      return {
        type: Type.OBJECT,
        properties,
        required,
      };
    };

    // Use 1-call chunks for 1–4 day trips (<=36 stops) and execute sequentially so we never trigger free-tier RPM bursts
    const MAX_DAYS_PER_CHUNK = 4;
    const MAX_STOPS_PER_CHUNK = 36;
    const initialChunks: (typeof daySpecs)[] = [];
    let currentChunk: typeof daySpecs = [];
    let currentChunkStops = 0;

    for (const spec of daySpecs) {
      if (
        currentChunk.length > 0 &&
        (currentChunk.length >= MAX_DAYS_PER_CHUNK ||
          currentChunkStops + spec.targetStops > MAX_STOPS_PER_CHUNK)
      ) {
        initialChunks.push(currentChunk);
        currentChunk = [];
        currentChunkStops = 0;
      }
      currentChunk.push(spec);
      currentChunkStops += spec.targetStops;
    }
    if (currentChunk.length > 0) {
      initialChunks.push(currentChunk);
    }

    console.info(
      `[Generate Itinerary] start: ${cities}, ${country} | days=${totalDays} pace=${pace} chunks=${initialChunks.length}`
    );

    const monthBucket = arrivalDate ? arrivalDate.slice(0, 7) : "any";
    const insightsCacheKey = `en|${country}|${cities}|${districts || ""}|${monthBucket}`.toLowerCase();
    let bundledInsights: any = insightsCache.get(insightsCacheKey);

    const rawDaysMap = new Map<number, any>();
    let parsedTotalHours: number | undefined;
    let parsedAvailableHours: number | undefined;
    let lastChunkError: any = null;

    const ingestChunkDays = (chunk: typeof daySpecs, chunkDays: any[]) => {
      const validDays = chunkDays.filter((d: any) => Array.isArray(d?.locations) && d.locations.length > 0);
      const unassignedInChunk = chunk.map((c) => c.dayNumber).filter((n) => !rawDaysMap.has(n));

      // First pass: exact dayNumber matches inside this chunk
      const leftovers: any[] = [];
      for (const d of validDays) {
        const num = Number(d?.dayNumber);
        if (unassignedInChunk.includes(num) && !rawDaysMap.has(num)) {
          rawDaysMap.set(num, { ...d, dayNumber: num });
        } else {
          leftovers.push(d);
        }
      }

      // Second pass: if the model misnumbered dayNumber (e.g., returned 1, 1, 2), map remaining valid days to unassigned slots
      const remainingSlots = chunk.map((c) => c.dayNumber).filter((n) => !rawDaysMap.has(n));
      for (let i = 0; i < Math.min(leftovers.length, remainingSlots.length); i++) {
        const slot = remainingSlots[i];
        rawDaysMap.set(slot, { ...leftovers[i], dayNumber: slot });
      }
    };

    for (let chunkIdx = 0; chunkIdx < initialChunks.length; chunkIdx++) {
      const chunk = initialChunks[chunkIdx];
      const shouldIncludeInsights = chunkIdx === 0 && !bundledInsights;

      if (chunkIdx > 0) {
        // Breathing room between sequential chunks so free-tier RPM stays clean
        await new Promise((resolve) => setTimeout(resolve, 900));
      }

      const usedNames = Array.from(rawDaysMap.values()).flatMap((d: any) =>
        (d.locations || []).map((l: any) => String(l.name || "")).filter(Boolean)
      );

      try {
        const chunkPrompt = buildItineraryPrompt(chunk, usedNames, shouldIncludeInsights);
        const chunkMinStops = Math.min(...chunk.map((d) => d.minRequiredStops));
        const chunkRes = await generateContentWithRetry(
          chunkPrompt,
          {
            responseMimeType: "application/json",
            responseSchema: buildItinerarySchema(chunk.length, shouldIncludeInsights, chunkMinStops),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
          {
            timeoutMs: 55_000,
            label: `itinerary-chunk-${chunkIdx + 1}/${initialChunks.length}`,
          }
        );

        const rawText = chunkRes.text;
        if (!rawText) {
          throw new Error("Empty itinerary response received. Please try again.");
        }

        const chunkParsed = extractJsonFromText(rawText);
        if (chunkIdx === 0) {
          parsedTotalHours = chunkParsed.totalHours;
          parsedAvailableHours = chunkParsed.availableHours;
          if (shouldIncludeInsights && chunkParsed.insights) {
            bundledInsights = {
              events: Array.isArray(chunkParsed.insights.events) ? chunkParsed.insights.events.slice(0, 6) : [],
              localTips: Array.isArray(chunkParsed.insights.localTips)
                ? chunkParsed.insights.localTips.slice(0, 6)
                : [],
              transportSummary: chunkParsed.insights.transportSummary || "",
              weatherOrSeasonNote: chunkParsed.insights.weatherOrSeasonNote || "",
              sources: [],
            };
            insightsCache.set(insightsCacheKey, bundledInsights);
          }
        }

        const chunkDays: any[] = Array.isArray(chunkParsed.days) ? chunkParsed.days : [];
        ingestChunkDays(chunk, chunkDays);
      } catch (chunkErr: any) {
        lastChunkError = chunkErr;
        console.warn(
          `[Generate Itinerary] Batch ${chunkIdx + 1}/${initialChunks.length} failed:`,
          chunkErr?.message || chunkErr
        );
        if (chunkIdx === 0 && rawDaysMap.size === 0) {
          throw chunkErr;
        }
      }
    }

    // Safety-net repair pass: at most 1 repair chunk (up to 3 missing days) to protect free-tier quota
    const missingSpecs = daySpecs.filter((s) => !rawDaysMap.has(s.dayNumber));
    if (missingSpecs.length > 0) {
      const repairChunks: (typeof daySpecs)[] = [];
      for (let i = 0; i < missingSpecs.length; i += 3) {
        repairChunks.push(missingSpecs.slice(i, i + 3));
      }

      for (let rIdx = 0; rIdx < Math.min(repairChunks.length, 1); rIdx++) {
        const chunk = repairChunks[rIdx];
        await new Promise((resolve) => setTimeout(resolve, 900));
        try {
          const usedNames = Array.from(rawDaysMap.values()).flatMap((d: any) =>
            (d.locations || []).map((l: any) => String(l.name || "")).filter(Boolean)
          );
          const chunkPrompt = buildItineraryPrompt(chunk, usedNames, false);
          const repairMinStops = Math.min(...chunk.map((d) => d.minRequiredStops));
          const chunkRes = await generateContentWithRetry(
            chunkPrompt,
            {
              responseMimeType: "application/json",
              responseSchema: buildItinerarySchema(chunk.length, false, repairMinStops),
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
            {
              timeoutMs: 45_000,
              label: `itinerary-repair-${rIdx + 1}`,
            }
          );
          if (chunkRes.text) {
            const chunkParsed = extractJsonFromText(chunkRes.text);
            const chunkDays: any[] = Array.isArray(chunkParsed.days) ? chunkParsed.days : [];
            ingestChunkDays(chunk, chunkDays);
          }
        } catch (repairErr: any) {
          lastChunkError = repairErr;
          console.warn("[Generate Itinerary] Missing-day repair chunk failed:", repairErr?.message || repairErr);
        }
      }
    }

    const palette = ["indigo", "emerald", "amber", "rose", "blue", "purple", "cyan", "violet"];

    const presentDaySpecs = daySpecs.filter((spec) => rawDaysMap.has(spec.dayNumber));
    const preNormalizedDays = presentDaySpecs.map((spec) => {
      const day = rawDaysMap.get(spec.dayNumber);
      const dayFallbackArea = spec.district || spec.city || districts || cities;
      const normalizedLocations = normalizeDayLocations(
        day.locations || [],
        spec.startHour,
        dayFallbackArea,
        country
      );
      return {
        spec,
        day,
        date: spec.date,
        locations: normalizedLocations,
      };
    });

    const enrichedDaysLocations = await enrichItineraryDaysWithOpeningHours(
      preNormalizedDays.map((d) => ({ locations: d.locations, date: d.date }))
    );

    const normalizedDays = preNormalizedDays.map((entry, idx) => ({
      dayNumber: entry.spec.dayNumber,
      date: entry.spec.date,
      title: entry.day.title || `${entry.spec.city || cities} — Day ${entry.spec.dayNumber}`,
      color: entry.day.color || palette[idx % palette.length],
      city: entry.spec.city,
      district: entry.spec.district,
      startHour: entry.spec.startHour,
      endHour: entry.spec.endHour,
      locations: enrichedDaysLocations[idx] || entry.locations,
    }));

    if (normalizedDays.length === 0) {
      throw lastChunkError || new Error("Failed to generate itinerary days. Please try again.");
    }

    const payload = {
      totalHours: parsedTotalHours || computedTotalHours,
      availableHours: parsedAvailableHours || computedAvailableHours,
      pace,
      days: normalizedDays,
      insights: bundledInsights,
    };

    // Only cache complete itineraries so a partial result can never poison the cache
    if (normalizedDays.length === totalDays) {
      itineraryCache.set(itineraryCacheKey, payload);
    }

    console.info(
      `[Generate Itinerary] done: ${cities}, ${country} | days=${normalizedDays.length}/${totalDays} stops=[${normalizedDays
        .map((d) => d.locations.length)
        .join(",")}] in ${Date.now() - reqStartedAt}ms`
    );

    res.json(payload);
  } catch (error: any) {
    console.error(`Generate itinerary error (${Date.now() - reqStartedAt}ms):`, error);
    res.status(500).json({ error: error.message || "Failed to generate itinerary." });
  }
});

// 2. Per-Day Natural Language Prompt Editor & Spontaneous Recommender
app.post("/api/modify-day", interactiveLimiter, async (req, res) => {
  try {
    const { day, inputs, pace = "orta" } = req.body;
    const userRequest = sanitizeText(req.body?.userRequest, 400);
    if (!day || !userRequest) {
      return res.status(400).json({ error: "Day details and your request are required." });
    }

    const paceRules = getPaceRules(pace);
    const city = inputs?.cities || "";
    const country = inputs?.country || "";
    const districts = inputs?.districts || "";
    const dayStart = day.startHour || inputs?.globalStartHour || "09:00";
    const dayEndLabel = formatExtendedHourLabel(day.endHour || inputs?.globalEndHour || "23:00");

    const stopSignature = (day.locations || [])
      .map((l: any) => String(l.name || "").trim().toLowerCase())
      .join("|");
    const modifyCacheKey = `${city}|${country}|${day.dayNumber}|${stopSignature}|${userRequest.toLowerCase()}`;
    const cachedModification = modifyDayCache.get(modifyCacheKey);
    if (cachedModification) {
      return res.json(cachedModification);
    }

    const currentStopsSummary = (day.locations || []).map((l: any, idx: number) => ({
      order: idx + 1,
      name: l.name,
      suggestedTime: l.suggestedTime,
      duration: l.duration,
      category: l.category || "gezi",
      lat: l.lat,
      lng: l.lng,
      address: l.address,
      isNextDay: Boolean(l.isNextDay),
    }));

    const prompt = `
      You are an experienced local travel companion walking the city alongside the user.
      The traveler is viewing Day ${day.dayNumber} ("${day.title}") of their trip to ${city}, ${country} ${
      districts ? `(${districts})` : ""
    } and submitted a live adjustment request.

      ### Day Schedule & Pace:
      - Window: ${dayStart} → ${dayEndLabel}
      - Pace: ${paceRules.label}
      - Overall Trip Focus: ${inputs?.travelStyle || "General Highlights"} (Note: Freely honor spontaneous cravings like a cinema, quiet café, romantic viewpoint, gelato, or cocktail bar!)

      ### Current Stops on Day ${day.dayNumber}:
      ${JSON.stringify(currentStopsSummary)}

      ### Traveler's Request:
      "${userRequest.trim()}"

      ### YOUR TASK:
      Recommend REAL, verified venues genuinely close to this day's geographic path.
      Choose the appropriate mode:
      - If the traveler asks to add, remove, reorder, or reshape the day directly (e.g., "Add an indie cinema", "Insert a romantic sunset terrace", "Squeeze in a gelato stop", "Swap the museum for a park"):
        → Return "mode": "updated". Preserve existing stops while inserting/adjusting the requested venue(s) in the most logical geographic and chronological position (mark post-midnight stops isNextDay: true). Provide the FULL updated stop list in "updatedLocations" (and leave "suggestedSpots" empty).
      - If the traveler is undecided or asking for ideas/options (e.g., "I'm tired, suggest a quiet café nearby", "What good cinemas are near this route?", "Suggest late-night options"):
        → Return "mode": "suggestions". Provide 3 real, route-friendly recommendations in "suggestedSpots" with exact coordinates, suggested time slot, and why each fits so they can add their pick with one click (and leave "updatedLocations" empty).

      Write all text in natural, concise English. Use internal category keys: gezi, yemek, atistirmalik, kafe, gece, etkinlik, sinema, romantik, alisveris, doga.
    `;

    const spotSchema = {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        description: { type: Type.STRING },
        anecdote: { type: Type.STRING },
        duration: { type: Type.STRING },
        lat: { type: Type.NUMBER },
        lng: { type: Type.NUMBER },
        suggestedTime: { type: Type.STRING },
        address: { type: Type.STRING },
        category: { type: Type.STRING },
        practicalTip: { type: Type.STRING },
        transportFromPrev: { type: Type.STRING },
        isNextDay: { type: Type.BOOLEAN },
        extraPlaces: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        "name",
        "description",
        "anecdote",
        "duration",
        "lat",
        "lng",
        "suggestedTime",
        "address",
        "category",
        "practicalTip",
        "transportFromPrev",
        "isNextDay",
        "extraPlaces",
      ],
    };

    const response = await generateContentWithRetry(
      prompt,
      {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            mode: { type: Type.STRING, description: "Either 'updated' or 'suggestions'" },
            assistantNote: { type: Type.STRING },
            updatedLocations: { type: Type.ARRAY, items: spotSchema },
            suggestedSpots: { type: Type.ARRAY, items: spotSchema },
          },
          required: ["mode", "assistantNote"],
        },
      },
      { timeoutMs: 30_000, label: "modify-day" }
    );

    const sources = extractGroundingSources(response);
    const parsed = extractJsonFromText(response.text || "{}");

    const mode = parsed.mode === "suggestions" ? "suggestions" : "updated";
    const rawUpdatedLocations =
      mode === "updated" && Array.isArray(parsed.updatedLocations) && parsed.updatedLocations.length > 0
        ? normalizeDayLocations(parsed.updatedLocations, dayStart, districts || city, country)
        : undefined;

    const rawSuggestedSpots =
      Array.isArray(parsed.suggestedSpots) && parsed.suggestedSpots.length > 0
        ? normalizeDayLocations(parsed.suggestedSpots, dayStart, districts || city, country)
        : undefined;

    const [updatedLocations, suggestedSpots] = await Promise.all([
      rawUpdatedLocations ? enrichLocationsWithOpeningHours(rawUpdatedLocations, day.date) : Promise.resolve(undefined),
      rawSuggestedSpots ? enrichLocationsWithOpeningHours(rawSuggestedSpots, day.date) : Promise.resolve(undefined),
    ]);

    const payload = {
      mode: updatedLocations ? "updated" : "suggestions",
      assistantNote: parsed.assistantNote || "Reviewed your request for this day.",
      updatedLocations,
      suggestedSpots,
      sources,
    };
    modifyDayCache.set(modifyCacheKey, payload);
    res.json(payload);
  } catch (error: any) {
    console.error("Modify day error:", error);
    res.status(500).json({ error: error.message || "Failed to update this day." });
  }
});

// 3. Deep Place Guide & External Sources (Hybrid: Free English Wikipedia + OSM first, opt-in AI fallback + 24h cache)
app.post("/api/place-guide", openDataLimiter, async (req, res) => {
  try {
    const { location, arrivalDate } = req.body;
    const allowAi = Boolean(req.body?.allowAi);
    const city = sanitizeText(req.body?.city, 80);
    const country = sanitizeText(req.body?.country, 80);
    if (!location?.name) {
      return res.status(400).json({ error: "Location details are required." });
    }

    const placeName = sanitizeText(location.name, 140);
    const aiCacheKey = `en|${placeName}|${city}|${country}|ai`.toLowerCase();
    const freeCacheKey = `en|${placeName}|${city}|${country}|free`.toLowerCase();

    const cachedAi = placeGuideCache.get(aiCacheKey);
    if (cachedAi) {
      return res.json(cachedAi);
    }
    if (!allowAi) {
      const cachedFree = placeGuideCache.get(freeCacheKey);
      if (cachedFree) {
        return res.json(cachedFree);
      }
    }

    // Step 1: Try 100% free English Wikipedia + OpenStreetMap (uses zero Gemini quota)
    const freeGuide = await fetchFreePlaceGuide({
      name: placeName,
      description: location.description,
      anecdote: location.anecdote,
      practicalTip: location.practicalTip,
      transportFromPrev: location.transportFromPrev,
      openingHours: location.openingHours,
      address: location.address,
      lat: typeof location.lat === "number" ? location.lat : undefined,
      lng: typeof location.lng === "number" ? location.lng : undefined,
      city,
      country,
      fallbackToBasic: !allowAi,
    });
    if (freeGuide) {
      placeGuideCache.set(freeCacheKey, freeGuide);
      return res.json(freeGuide);
    }

    // Step 2: Opt-in Gemini visitor guide (only when allowAi === true and Wikipedia did not match)
    const prompt = `
      Perform a live web search for "${placeName}" (${location.address || `${city || ""}, ${country || ""}`})${
      arrivalDate ? ` considering visits around ${arrivalDate}` : ""
    }.
      Prepare a concise, practical visitor guide in JSON:
      {
        "summary": "2-sentence overview of the place and current status",
        "openingHours": "Current opening hours (e.g., Daily 09:00 - 19:00)",
        "estimatedCost": "Entry fee or typical spend per person (e.g., Free or ~€15)",
        "highlights": ["Must-see detail 1", "Detail 2", "Detail 3"],
        "foodOrDrinkTips": "What to try inside or right next door",
        "gettingThere": "Nearest metro/tram/bus stop and simple directions",
        "bestTimeToVisit": "Best time of day to avoid crowds"
      }
    `;

    const response = await generateContentWithRetry(
      prompt,
      {
        responseMimeType: "application/json",
      },
      { timeoutMs: 25_000, label: "place-guide" }
    );

    const sources = extractGroundingSources(response);
    const parsed = extractJsonFromText(response.text || "{}");

    const guidePayload = {
      summary: parsed.summary || location.description || "",
      openingHours: parsed.openingHours || "Verify current hours via external sources.",
      estimatedCost: parsed.estimatedCost || "Varies",
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights : [],
      foodOrDrinkTips: parsed.foodOrDrinkTips || "",
      gettingThere: parsed.gettingThere || "",
      bestTimeToVisit: parsed.bestTimeToVisit || "",
      sources,
      sourceType: "ai" as const,
    };
    placeGuideCache.set(aiCacheKey, guidePayload);
    res.json(guidePayload);
  } catch (error: any) {
    console.error("Place guide error:", error);
    res.status(500).json({ error: error.message || "Could not load place guide." });
  }
});

// 4. In-App Travel Research Endpoint (Cached 6h to save free-tier quota)
app.post("/api/research", interactiveLimiter, async (req, res) => {
  try {
    const query = sanitizeText(req.body?.query, 300);
    const city = sanitizeText(req.body?.city, 80);
    const country = sanitizeText(req.body?.country, 80);
    const { arrivalDate, departureDate } = req.body;
    if (!query) {
      return res.status(400).json({ error: "A search question is required." });
    }

    const cacheKey = `en|${query}|${city}|${country}`.toLowerCase();
    const cached = researchCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const contextLoc = [city, country].filter(Boolean).join(", ");
    const dateCtx = arrivalDate && departureDate ? ` (${arrivalDate} – ${departureDate})` : "";

    const prompt = `
      The traveler is asking the following question about ${
        contextLoc ? `their trip to "${contextLoc}"${dateCtx}` : "their trip"
      }:
      "${query}"

      Perform a live web search (Google Search) and give a clear, direct, source-backed, and practical answer.

      Return ONLY valid JSON in natural English:
      {
        "answer": "Direct, practical 2-sentence answer",
        "bulletPoints": ["Concrete fact/price/hour/venue bullet 1", "Bullet 2", "Bullet 3"]
      }
    `;

    const response = await generateContentWithRetry(
      prompt,
      {
        responseMimeType: "application/json",
      },
      { timeoutMs: 25_000, label: "research" }
    );

    const sources = extractGroundingSources(response);
    const parsed = extractJsonFromText(response.text || "{}");

    const payload = {
      query,
      answer: parsed.answer || "",
      bulletPoints: Array.isArray(parsed.bulletPoints) ? parsed.bulletPoints : [],
      sources,
    };
    researchCache.set(cacheKey, payload);
    res.json(payload);
  } catch (error: any) {
    console.error("Research error:", error);
    res.status(500).json({ error: error.message || "Could not fetch research results." });
  }
});

// 5. Nearby Spots Endpoint (Hybrid: Free Komoot Photon + OSM Overpass first -> Zero Quota; Gemini fallback for vibe queries)
app.post("/api/nearby", openDataLimiter, async (req, res) => {
  try {
    const locationName = sanitizeText(req.body?.locationName, 140);
    const category = sanitizeText(req.body?.category, 40);
    const query = sanitizeText(req.body?.query, 120);
    const city = sanitizeText(req.body?.city, 80);
    const country = sanitizeText(req.body?.country, 80);
    const lat = typeof req.body?.lat === "number" ? req.body.lat : Number(req.body?.lat);
    const lng = typeof req.body?.lng === "number" ? req.body.lng : Number(req.body?.lng);

    if (!locationName || !category) {
      return res.status(400).json({ error: "Location name and category are required." });
    }

    const latKey = Number.isFinite(lat) ? lat.toFixed(3) : "0";
    const lngKey = Number.isFinite(lng) ? lng.toFixed(3) : "0";
    const cacheKey = `en|${category}|${query}|${latKey}|${lngKey}|${city}`.toLowerCase();
    const cached = nearbyCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
      const osmResult = await fetchFreeNearbyFromOSM({
        lat,
        lng,
        category,
        query,
        city,
        country,
      });

      const minMatchesNeeded = 1;
      if (osmResult && osmResult.places.length >= minMatchesNeeded) {
        nearbyCache.set(cacheKey, osmResult);
        return res.json(osmResult);
      }
    }

    const searchExtra = query
      ? `The traveler specifically searched for "${query}"; prioritize matching spots.`
      : "";

    const prompt = `
      The traveler is right next to "${locationName}" (lat: ${lat || ""}, lng: ${lng || ""}) in "${city || ""}, ${country || ""}".
      Perform a live web search to find the 4 best REAL "${category}" spots within walking or short driving distance.
      ${searchExtra}

      Category mapping:
      - restoran: Local dining, restaurants, dinner spots
      - cafe: Specialty coffee, cozy cafés, bakeries, breakfast
      - atistirmalik: Gelato, local desserts, street food, quick bites
      - bar: Pubs, cocktail bars, wine bars, nightlife
      - sinema: Cinemas, indie film houses, theaters, live venues
      - benzinlik: Fuel stations & convenience stops

      Return ONLY valid JSON in natural English:
      {
        "places": [
          {
            "name": "Real Venue Name",
            "description": "Why it's worth visiting, signature items, and vibe",
            "distance": "e.g., 220m, ~3 min walk",
            "address": "Full street address",
            "lat": 41.8902,
            "lng": 12.4922,
            "estimatedDuration": "e.g., 30 min or 1 hr"
          }
        ]
      }
    `;

    const response = await generateContentWithRetry(
      prompt,
      {
        responseMimeType: "application/json",
      },
      { timeoutMs: 25_000, label: "nearby" }
    );

    const sources = extractGroundingSources(response);
    const parsed = extractJsonFromText(response.text || "{}");

    const payload = {
      places: Array.isArray(parsed.places) ? parsed.places : [],
      sources,
    };
    nearbyCache.set(cacheKey, payload);
    res.json(payload);
  } catch (error: any) {
    console.error("Nearby error:", error);
    res.status(500).json({ error: error.message || "Could not search nearby spots." });
  }
});

// 6. Alternative Location Generator
app.post("/api/alternative", interactiveLimiter, async (req, res) => {
  try {
    const {
      currentPlaceName,
      travelStyle,
      cities,
      country,
      districts,
      pace = "orta",
      suggestedTime,
      existingNames = [],
    } = req.body;

    if (!currentPlaceName) {
      return res.status(400).json({ error: "Current stop name is required." });
    }

    const paceRules = getPaceRules(pace);

    const prompt = `
      The traveler wants to skip "${currentPlaceName}" during their trip to "${
      districts ? `${districts}, ` : ""
    }${cities || ""}, ${country || ""}" and swap it for a fresh, real alternative.
      - Theme: ${travelStyle || "General Highlights"}
      - Pace: ${paceRules.label}
      - Time Slot: ${suggestedTime || "Similar time slot"}
      - Already in itinerary (NEVER repeat): ${JSON.stringify(existingNames)}

      Recommend a great real alternative in the same area/neighborhood with accurate coordinates and address.
      Write all fields in English (keep "category" as one of: gezi, yemek, atistirmalik, kafe, gece, etkinlik, sinema, romantik, alisveris, doga) and follow the JSON schema.
    `;

    const response = await generateContentWithRetry(
      prompt,
      {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            description: { type: Type.STRING },
            anecdote: { type: Type.STRING },
            duration: { type: Type.STRING },
            lat: { type: Type.NUMBER },
            lng: { type: Type.NUMBER },
            suggestedTime: { type: Type.STRING },
            address: { type: Type.STRING },
            category: { type: Type.STRING },
            practicalTip: { type: Type.STRING },
            transportFromPrev: { type: Type.STRING },
            isNextDay: { type: Type.BOOLEAN },
            extraPlaces: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            "name",
            "description",
            "anecdote",
            "duration",
            "lat",
            "lng",
            "suggestedTime",
            "address",
            "category",
            "practicalTip",
            "extraPlaces",
          ],
        },
      },
      { timeoutMs: 25_000, label: "alternative" }
    );

    if (!response.text) {
      throw new Error("Could not generate an alternative stop.");
    }

    const parsedAlt = extractJsonFromText(response.text);
    const [normalizedAlt] = normalizeDayLocations(
      [parsedAlt],
      "09:00",
      districts || cities || "",
      country || ""
    );
    const [enrichedAlt] = await enrichLocationsWithOpeningHours([normalizedAlt || parsedAlt]);

    res.json(enrichedAlt || normalizedAlt || parsedAlt);
  } catch (error: any) {
    console.error("Alternative error:", error);
    res.status(500).json({ error: error.message || "Failed to generate an alternative stop." });
  }
});

// 7. Expand Itinerary Endpoint (Adds real extra stops per day)
app.post("/api/expand-itinerary", heavyLimiter, async (req, res) => {
  try {
    const { itinerary, travelStyle, cities, country, districts, pace = "hizli" } = req.body;
    if (!itinerary || !Array.isArray(itinerary.days)) {
      return res.status(400).json({ error: "No valid itinerary found to expand." });
    }

    const paceRules = getPaceRules(pace);
    const simplified = itinerary.days.map((d: any) => ({
      dayNumber: d.dayNumber,
      startHour: d.startHour || "09:00",
      endHour: formatExtendedHourLabel(d.endHour || "23:00"),
      existing: (Array.isArray(d.locations) ? d.locations : []).map((l: any) => ({
        name: l?.name || "",
        time: l?.suggestedTime || "",
      })),
    }));

    const prompt = `
      The traveler wants to enrich their "${districts ? `${districts}, ` : ""}${cities || ""}, ${country || ""}" itinerary with more stops.
      Theme: ${travelStyle || "General Highlights"} | Pace: ${paceRules.label}
      Current days:
      ${JSON.stringify(simplified)}

      For each day, recommend 3 REAL additional stops NOT already in the list that sit naturally along that day's route (e.g., local gelato/bakery/street food, scenic alley/arcade, viewpoint, or late-night venue).
      Give each new stop a realistic suggestedTime within that day's window (set isNextDay: true if past 00:00).
      Write all fields in English (keep "category" as one of: gezi, yemek, atistirmalik, kafe, gece, etkinlik, sinema, romantik, alisveris, doga).
    `;

    const response = await generateContentWithRetry(
      prompt,
      {
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            days: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  dayNumber: { type: Type.INTEGER },
                  newLocations: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        description: { type: Type.STRING },
                        anecdote: { type: Type.STRING },
                        duration: { type: Type.STRING },
                        lat: { type: Type.NUMBER },
                        lng: { type: Type.NUMBER },
                        suggestedTime: { type: Type.STRING },
                        address: { type: Type.STRING },
                        category: { type: Type.STRING },
                        practicalTip: { type: Type.STRING },
                        transportFromPrev: { type: Type.STRING },
                        isNextDay: { type: Type.BOOLEAN },
                        extraPlaces: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                      required: [
                        "name",
                        "description",
                        "anecdote",
                        "duration",
                        "lat",
                        "lng",
                        "suggestedTime",
                        "address",
                        "category",
                        "practicalTip",
                        "extraPlaces",
                      ],
                    },
                  },
                },
                required: ["dayNumber", "newLocations"],
              },
            },
          },
          required: ["days"],
        },
      },
      { timeoutMs: 55_000, label: "expand-itinerary" }
    );

    const parsed = extractJsonFromText(response.text || "{}");

    const dayNewStopsRaw = itinerary.days.map((origDay: any) => {
      const origLocations = Array.isArray(origDay.locations) ? origDay.locations : [];
      const expansion = parsed.days?.find((d: any) => d.dayNumber === origDay.dayNumber);
      const existingNames = new Set(
        origLocations.map((l: any) => String(l?.name || "").toLowerCase().trim())
      );
      const freshRaw = (Array.isArray(expansion?.newLocations) ? expansion.newLocations : [])
        .filter((l: any) => l?.name && !existingNames.has(String(l.name).toLowerCase().trim()))
        .map((l: any) => ({ ...l, isVisited: false, isIgnored: false }));
      return { locations: freshRaw, date: origDay.date };
    });

    const enrichedNewStopsPerDay = await enrichItineraryDaysWithOpeningHours(dayNewStopsRaw);

    const updatedDays = itinerary.days.map((origDay: any, idx: number) => {
      const origLocations = Array.isArray(origDay.locations) ? origDay.locations : [];
      const freshEnriched = enrichedNewStopsPerDay[idx] || [];

      const merged = normalizeDayLocations(
        [...origLocations, ...freshEnriched],
        origDay.startHour || "09:00",
        origDay.district || origDay.city || districts || cities || "",
        country || ""
      );

      return {
        ...origDay,
        locations: merged,
      };
    });

    res.json({
      ...itinerary,
      days: updatedDays,
    });
  } catch (error: any) {
    console.error("Expand itinerary error:", error);
    res.status(500).json({ error: error.message || "Failed to expand itinerary." });
  }
});

// 8. Free Street-Level Route Geometry Proxy (OSRM - Zero API Key Required)
const routeGeometryCache = new Map<
  string,
  { path: [number, number][]; distanceMeters: number; durationSeconds: number }
>();

app.post("/api/route-geometry", openDataLimiter, async (req, res) => {
  try {
    const { coordinates, profile = "foot" } = req.body;
    if (!Array.isArray(coordinates) || coordinates.length < 2) {
      return res.json({ path: null, distanceMeters: 0, durationSeconds: 0 });
    }

    const validCoords = coordinates
      .filter(
        (c: any) =>
          typeof c?.lat === "number" &&
          typeof c?.lng === "number" &&
          !isNaN(c.lat) &&
          !isNaN(c.lng) &&
          (c.lat !== 0 || c.lng !== 0)
      )
      .slice(0, 25);

    if (validCoords.length < 2) {
      return res.json({ path: null, distanceMeters: 0, durationSeconds: 0 });
    }

    const safeProfile = profile === "driving" ? "driving" : "foot";
    const coordStr = validCoords
      .map((c: any) => `${Number(c.lng).toFixed(5)},${Number(c.lat).toFixed(5)}`)
      .join(";");

    const cacheKey = `${safeProfile}:${coordStr}`;
    const cached = routeGeometryCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    // Primary: FOSSGIS dedicated pedestrian/car OSRM servers (router.project-osrm.org only hosts car profiles)
    const osrmUrls =
      safeProfile === "driving"
        ? [
            `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coordStr}?overview=full&geometries=geojson`,
            `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`,
          ]
        : [
            `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordStr}?overview=full&geometries=geojson`,
            `https://router.project-osrm.org/route/v1/foot/${coordStr}?overview=full&geometries=geojson`,
          ];

    let route: any = null;
    for (const osrmUrl of osrmUrls) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);
      try {
        const osrmRes = await fetch(osrmUrl, {
          signal: controller.signal,
          headers: { "User-Agent": "TripPlannerAlpersWorks/1.0" },
        });
        clearTimeout(timeoutId);
        if (!osrmRes.ok) continue;
        const data: any = await osrmRes.json();
        const candidate = data?.routes?.[0];
        if (Array.isArray(candidate?.geometry?.coordinates) && candidate.geometry.coordinates.length >= 2) {
          route = candidate;
          break;
        }
      } catch {
        clearTimeout(timeoutId);
      }
    }

    if (!route) {
      return res.json({ path: null, distanceMeters: 0, durationSeconds: 0 });
    }

    const pathLatLng: [number, number][] = route.geometry.coordinates.map(
      (pair: [number, number]) => [pair[1], pair[0]]
    );

    const distanceMeters = Math.round(route.distance || 0);
    let durationSeconds = Math.round(route.duration || 0);

    // Sanity check walking speed: if a fallback server returned car-speed duration (> 2.2 m/s), compute realistic ~4.5 km/h walk duration
    if (safeProfile === "foot" && distanceMeters > 0) {
      const impliedSpeedMps = durationSeconds > 0 ? distanceMeters / durationSeconds : Infinity;
      if (impliedSpeedMps > 2.2) {
        durationSeconds = Math.round(distanceMeters / 1.25);
      }
    }

    const payload = {
      path: pathLatLng,
      distanceMeters,
      durationSeconds,
    };

    if (routeGeometryCache.size > 200) {
      const firstKey = routeGeometryCache.keys().next().value;
      if (firstKey) routeGeometryCache.delete(firstKey);
    }
    routeGeometryCache.set(cacheKey, payload);

    return res.json(payload);
  } catch (error) {
    console.error("Route geometry error:", error);
    return res.json({ path: null, distanceMeters: 0, durationSeconds: 0 });
  }
});

export default app;
