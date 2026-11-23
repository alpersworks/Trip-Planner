import express from "express";
import http from "http";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import { fetchFreeNearbyFromOSM, fetchFreePlaceGuide } from "./server/freeData.ts";
import { TtlCache, createRateLimiter } from "./server/cacheAndLimits.ts";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));

// Per-IP sliding-window rate limiters to protect free-tier quota on public deployments
const heavyLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 15,
  message: "Too many itinerary requests in a short time. Please wait a few minutes and try again.",
});
const interactiveLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 35,
});
const openDataLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 80,
});

// Bounded server-side TTL caches (reduces API quota consumption across visitors)
const insightsCache = new TtlCache<any>(100, 6 * 60 * 60 * 1000); // 6 hours
const placeGuideCache = new TtlCache<any>(200, 24 * 60 * 60 * 1000); // 24 hours
const nearbyCache = new TtlCache<any>(250, 6 * 60 * 60 * 1000); // 6 hours
const researchCache = new TtlCache<any>(150, 6 * 60 * 60 * 1000); // 6 hours
const itineraryCache = new TtlCache<any>(60, 2 * 60 * 60 * 1000); // 2 hours

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

// Shared Gemini client with required header
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Server API key is not configured. Please check the GEMINI_API_KEY environment variable.");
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

// Active free-tier-friendly models with fast latency and clean retry/fallback
async function generateContentWithRetry(prompt: string, config: Record<string, any> = {}) {
  const ai = getGeminiClient();
  const models = ["gemini-4-hydrogen", "gemini-3.1-flash-lite"];
  let lastError: any = null;

  for (const modelName of models) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const effectiveConfig: Record<string, any> = { ...config };
        if (modelName === "gemini-4-hydrogen" && !effectiveConfig.thinkingConfig) {
          effectiveConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: effectiveConfig,
        });
        if (response && response.text) {
          return response;
        }
      } catch (err: any) {
        lastError = err;
        const errStr = String(err?.message || err);
        console.warn(`[Route Service] ${modelName} attempt ${attempt} error:`, errStr.slice(0, 220));

        if (
          errStr.includes("404") ||
          errStr.includes("NOT_FOUND") ||
          errStr.includes("429") ||
          errStr.includes("RESOURCE_EXHAUSTED")
        ) {
          break;
        }
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    }
  }

  const msg = String(lastError?.message || "");
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
    throw new Error("The free request limit was reached temporarily. Please wait a moment and try again.");
  }
  if (msg.includes("403") || msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED")) {
    throw new Error("API key could not be verified. Please check the GEMINI_API_KEY environment variable.");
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
    throw new Error("Response could not be parsed into the expected structure.");
  }
}

// Extended hour helpers (supports 24:00 = 00:00 midnight through 29:00 = 05:00 next morning)
function parseExtendedMinutes(timeStr: string): number {
  if (!timeStr) return 9 * 60;
  const clean = String(timeStr).trim();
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
        label: "Slow & Relaxed (Chill)",
        stopsPerHour: 0.42,
        minStops: 3,
        maxStops: 8,
        instruction:
          "Pace is SLOW & RELAXED (Chill): The traveler does not want to rush. Spend 1.5–2.5 hours comfortably per stop, with leisurely breakfasts and long coffee/dining breaks. Walking stretches should be short and restful.",
      };
    case "hizli":
      return {
        label: "Fast Pace (Active Explorer)",
        stopsPerHour: 0.82,
        minStops: 7,
        maxStops: 15,
        instruction:
          "Pace is FAST (Active Explorer): The traveler wants to see and experience as much as possible efficiently. Keep major visits focused at 45–60 minutes, keep meals practical (30–45 min), and weave in 15–30 minute mini stops like artisan gelato, local bakeries, street food, quick specialty coffee, or scenic viewpoints.",
      };
    case "maraton":
      return {
        label: "Maximum Explorer (Marathon)",
        stopsPerHour: 1.05,
        minStops: 9,
        maxStops: 20,
        instruction:
          "Pace is MAXIMUM EXPLORER (Marathon): Short trip, maximum experiences! Keep stops dynamic (30–45 min), favor grab-and-go street food, famous gelato/pastry counters, historic arcades, atmospheric side streets, and photo overlooks chained seamlessly together. Include late-night spots and midnight bites whenever hours run past midnight.",
      };
    case "orta":
    default:
      return {
        label: "Balanced Pace",
        stopsPerHour: 0.58,
        minStops: 5,
        maxStops: 11,
        instruction:
          "Pace is BALANCED: Classic comfortable exploration rhythm. 1–1.5 hours at key sights, regular sit-down lunch and dinner breaks, plus 1–2 pleasant coffee or dessert stops.",
      };
  }
}

// Chronological sorting relative to dayStartHour so 23:30 -> 00:30 -> 02:30 stays in exact logical order
function normalizeDayLocations(locations: any[], dayStartHour: string, fallbackCity: string, fallbackCountry: string) {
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

    // Normalize "25:00" back to "01:00" in displayed suggestedTime if model emitted 24+ format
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
  const d = new Date(`${isoDate}T12:00:00`);
  if (isNaN(d.getTime())) return undefined;
  d.setDate(d.getDate() + offset);
  return d.toISOString().split("T")[0];
}

// Fetch real web-grounded destination insights & upcoming events for the travel dates
async function fetchDestinationInsights(params: {
  country: string;
  cities: string;
  districts?: string;
  arrivalDate?: string;
  departureDate?: string;
}) {
  const { country, cities, districts, arrivalDate, departureDate } = params;
  const locationLabel = districts ? `${districts}, ${cities}, ${country}` : `${cities}, ${country}`;
  const dateRangeText =
    arrivalDate && departureDate
      ? `between ${arrivalDate} and ${departureDate}`
      : "in the coming days";

  const prompt = `
    Perform a live web search for "${locationLabel}" ${dateRangeText}.
    Find the following practical information:
    1. Real upcoming or ongoing events during these dates (${dateRangeText}): concerts, museum exhibitions, festivals, street markets, theater/cinema screenings, or seasonal events. If exact date matches are limited, include well-known recurring seasonal events or major exhibitions for that month.
    2. Practical airport transfer and local public transit / transit card summary.
    3. Expected seasonal weather and clothing/planning advice for those dates.
    4. 4 genuinely useful local tips (tickets, payment norms, tipping, opening-hour quirks, tourist traps to avoid).

    Respond ONLY with valid JSON strictly in English (no extra commentary):
    {
      "events": [
        {
          "name": "Event Name",
          "dateRange": "Dates or schedule",
          "venue": "Venue / Area",
          "category": "Concert / Exhibition / Festival / Market / Show",
          "description": "Concise 1-2 sentence overview"
        }
      ],
      "transportSummary": "2 practical sentences about transit cards and getting around",
      "weatherOrSeasonNote": "1-2 practical sentences about expected weather and packing",
      "localTips": ["Tip 1", "Tip 2", "Tip 3", "Tip 4"]
    }
  `;

  const monthBucket = arrivalDate ? arrivalDate.slice(0, 7) : "any";
  const cacheKey = `en|${country}|${cities}|${districts || ""}|${monthBucket}`.toLowerCase();
  const cached = insightsCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const response = await generateContentWithRetry(prompt, {
      tools: [{ googleSearch: {} }],
    });
    const sources = extractGroundingSources(response);
    const parsed = extractJsonFromText(response.text || "{}");

    const result = {
      events: Array.isArray(parsed.events) ? parsed.events.slice(0, 6) : [],
      localTips: Array.isArray(parsed.localTips) ? parsed.localTips.slice(0, 6) : [],
      transportSummary: parsed.transportSummary || "",
      weatherOrSeasonNote: parsed.weatherOrSeasonNote || "",
      sources,
    };
    insightsCache.set(cacheKey, result);
    return result;
  } catch (err) {
    console.warn("[Insights] Failed to fetch live destination insights:", err);
    return undefined;
  }
}

// 1. Generate Itinerary Endpoint
app.post("/api/generate-itinerary", heavyLimiter, async (req, res) => {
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
      return res.status(400).json({ error: "Destination country and city are required." });
    }

    const itineraryCacheKey = JSON.stringify({
      lang: "en",
      country: country.toLowerCase(),
      cities: cities.toLowerCase(),
      districts: districts.toLowerCase(),
      accommodation: accommodation.toLowerCase(),
      arrivalDate,
      departureDate,
      planType,
      daysCount,
      travelStyle,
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

    let totalDays = Number(daysCount) || 3;
    let computedTotalHours = totalDays * 24;
    let computedAvailableHours = totalDays * 10;

    if (arrivalDate && departureDate && arrivalTime && departureTime) {
      const start = new Date(`${arrivalDate}T${arrivalTime}`);
      const end = new Date(`${departureDate}T${departureTime}`);
      if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && end > start) {
        const diffMs = end.getTime() - start.getTime();
        computedTotalHours = Math.round(diffMs / (1000 * 60 * 60));
        computedAvailableHours = Math.max(2, Math.round((computedTotalHours - 4.5) * 10) / 10);
        if (planType === "flights") {
          totalDays = Math.max(1, Math.min(14, Math.ceil(diffMs / (1000 * 60 * 60 * 24))));
        }
      }
    }

    const daySpecs = Array.from({ length: totalDays }).map((_, i) => {
      const dayNumber = i + 1;
      const custom = customizeDayHours
        ? dayHours.find((h: any) => h.dayNumber === dayNumber)
        : null;
      const startHour = custom?.startHour || globalStartHour || "09:00";
      const endHour = custom?.endHour || globalEndHour || "23:00";
      const activeHours = calculateActiveHours(startHour, endHour);
      const isOvernight = parseExtendedMinutes(endHour) >= 24 * 60;
      const rawTarget = Math.round(activeHours * paceRules.stopsPerHour);
      const targetStops = Math.max(paceRules.minStops, Math.min(paceRules.maxStops, rawTarget));
      const dateStr = addDaysToIsoDate(arrivalDate, i);

      return {
        dayNumber,
        date: dateStr,
        startHour,
        endHour,
        endHourLabel: formatExtendedHourLabel(endHour),
        activeHours,
        isOvernight,
        targetStops,
      };
    });

    const daySpecsText = daySpecs
      .map(
        (d) =>
          `- Day ${d.dayNumber}${d.date ? ` (${d.date})` : ""}: Start ${d.startHour} → End ${d.endHourLabel} (${d.activeHours} active hours, target ~${d.targetStops} stops${
            d.isOvernight
              ? " | LATE-NIGHT CONTINUATION: Hours after 00:00 are part of this evening — schedule genuinely open late-night venues"
              : ""
          })`
      )
      .join("\n");

    const prompt = `
      You are a seasoned travel planner who knows cities on foot and understands neighborhood flow, local dining rhythms, and authentic street culture.
      Plan like a thoughtful human traveler who gets hungry, enjoys spontaneous coffee or gelato breaks, and knows how to chain neighborhoods together smoothly.

      ### Trip Details:
      - Country: ${country}
      - City / Cities: ${cities}
      - District / Neighborhood Focus: ${districts || "Open (City-wide)"}
      - Travel Dates: ${arrivalDate || "Not specified"} (${arrivalTime || ""}) → ${departureDate || "Not specified"} (${departureTime || ""})
      - Accommodation: ${accommodation || "Not specified"}
      - Planning Scope: ${planType === "flights" ? "Tailored to exact flight arrival/departure window" : `${totalDays}-day itinerary`}
      - Trip Style (in priority order): ${travelStyle || "General Highlights"}
      ${Array.isArray(travelStyles) && travelStyles.length > 0 ? `- Selected Themes: ${travelStyles.join(" → ")}` : ""}
      - Travel Pace: ${paceRules.label}

      ### PACE & RHYTHM RULE (CRITICAL):
      ${paceRules.instruction}

      ### DAY-BY-DAY SCHEDULE & LATE-NIGHT RULE (CRITICAL):
      ${daySpecsText}

      STRICT TIME FLOW RULES:
      1. Every day MUST start at its assigned start hour (e.g. 09:00 or 10:00) and move forward chronologically (morning → midday → evening → late night).
      2. If a day ends at "00:00 (Midnight)" or "01:00 / 02:00 / 03:00 / 04:00 (Next Night)", those past-midnight hours are a CONTINUATION of that same evening!
         - NEVER schedule backwards from 03:00 to 09:00.
         - Correct example: 09:30 → 11:00 → ... → 21:00 → 22:45 → 00:15 → 01:45 → 03:00.
         - Mark stops starting after 00:00 with "isNextDay": true and ONLY recommend venues genuinely open at those hours (cocktail bars, live music, pubs, late-night eateries, illuminated viewpoints, night walks, 24h bakeries).
      3. In flight mode, Day 1 begins ~1 hour after landing and the final day wraps up ~3.5 hours before departure whenever those times allow a sensible flow.

      ### HUMAN-CENTERED ROUTING RULES:
      - Even if the traveler did not select "Food & Drink" as their primary focus, real people still need lunch, dinner, and (especially on Fast/Marathon pace) quick coffee, gelato, pastry, or local street-food stops woven naturally into the walking flow.
      - Sequence each day's stops geographically so consecutive stops connect smoothly on foot or via short transit hops.
      - For every stop, include "transportFromPrev" (e.g., "6 min walk", "Metro Line 2 · 2 stops", or "Start of day" for the first stop) and a concrete "practicalTip" (e.g., "Book online tickets in advance to skip the 30-min queue").
      ${districts ? `- STRICT AREA BOUNDARY: All venues MUST be located inside or within walking distance of "${districts}" (${cities}, ${country}).` : `- STRICT AREA BOUNDARY: All venues MUST be located in "${cities}, ${country}".`}
      ${accommodation ? `- ACCOMMODATION START: Begin each day conveniently close to "${accommodation}".` : ""}
      - Every venue MUST be a real, existing place with accurate latitude/longitude coordinates and a real street address. Never invent fictional places.
      - Hit the target stop count (targetStops) specified for each day.

      Respond strictly in natural, polished English matching the JSON schema exactly.
    `;

    const itinerarySchema = {
      type: Type.OBJECT,
      properties: {
        totalHours: { type: Type.NUMBER },
        availableHours: { type: Type.NUMBER },
        days: {
          type: Type.ARRAY,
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
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                    anecdote: { type: Type.STRING, description: "Short local story or insider detail" },
                    duration: { type: Type.STRING, description: "e.g., 45 min, 1.5 hrs, 20 min" },
                    lat: { type: Type.NUMBER },
                    lng: { type: Type.NUMBER },
                    suggestedTime: { type: Type.STRING, description: "24-hour range, e.g., 09:30 - 10:30 or 01:00 - 02:30" },
                    address: { type: Type.STRING },
                    category: {
                      type: Type.STRING,
                      description: "Only one of: gezi, yemek, atistirmalik, kafe, gece, etkinlik, sinema, romantik, alisveris, doga",
                    },
                    practicalTip: { type: Type.STRING, description: "Practical booking, timing, or ordering tip" },
                    transportFromPrev: { type: Type.STRING, description: "How to reach from previous stop ('Start of day' for first stop)" },
                    isNextDay: { type: Type.BOOLEAN, description: "true if stop falls after 00:00 midnight" },
                    extraPlaces: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: "2 nearby bonus spots along the way",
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
                    "extraPlaces",
                  ],
                },
              },
            },
            required: ["dayNumber", "title", "color", "locations"],
          },
        },
      },
      required: ["totalHours", "availableHours", "days"],
    };

    const [itineraryResult, insightsResult] = await Promise.allSettled([
      generateContentWithRetry(prompt, {
        responseMimeType: "application/json",
        responseSchema: itinerarySchema,
      }),
      fetchDestinationInsights({ country, cities, districts, arrivalDate, departureDate }),
    ]);

    if (itineraryResult.status === "rejected") {
      throw itineraryResult.reason;
    }

    const rawText = itineraryResult.value.text;
    if (!rawText) {
      throw new Error("Could not generate itinerary data. Please try again.");
    }

    const parsed = JSON.parse(rawText);
    const palette = ["indigo", "emerald", "amber", "rose", "blue", "purple", "cyan", "violet"];

    const normalizedDays = (parsed.days || []).map((day: any, idx: number) => {
      const spec = daySpecs.find((s) => s.dayNumber === day.dayNumber) || daySpecs[idx] || daySpecs[0];
      const normalizedLocations = normalizeDayLocations(
        day.locations || [],
        spec.startHour,
        districts || cities,
        country
      );

      return {
        dayNumber: day.dayNumber || idx + 1,
        date: spec.date,
        title: day.title || `${cities} — Day ${idx + 1}`,
        color: day.color || palette[idx % palette.length],
        startHour: spec.startHour,
        endHour: spec.endHour,
        locations: normalizedLocations,
      };
    });

    const insights = insightsResult.status === "fulfilled" ? insightsResult.value : undefined;

    const payload = {
      totalHours: parsed.totalHours || computedTotalHours,
      availableHours: parsed.availableHours || computedAvailableHours,
      pace,
      days: normalizedDays,
      insights,
    };
    itineraryCache.set(itineraryCacheKey, payload);
    res.json(payload);
  } catch (error: any) {
    console.error("Generate itinerary error:", error);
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
      You are a knowledgeable local travel companion helping adjust Day ${day.dayNumber} ("${day.title}") in ${city}, ${country} ${districts ? `(${districts})` : ""}.

      ### Current Day Window & Pace:
      - Start: ${dayStart} → End: ${dayEndLabel}
      - Pace: ${paceRules.label}
      - Trip Concept: ${inputs?.travelStyle || "General Highlights"} (Always honor the traveler's spontaneous mood right now even if it differs from the overall trip theme.)

      ### Current Stops on Day ${day.dayNumber}:
      ${JSON.stringify(currentStopsSummary)}

      ### Traveler's Request:
      "${userRequest.trim()}"

      ### YOUR TASK:
      Use live web search (Google Search) to find real places geographically close to this day's route!
      Choose the right mode:
      - If the traveler explicitly asks to add, remove, swap, or modify stops on the day (e.g., "Add a cinema to this route", "Add a romantic dinner spot", "Squeeze in a gelato stop", "Replace the museum with a park"):
        → Return "mode": "updated". Preserve existing stops and weave the new stop(s) into the best chronological and geographic slot (adjust surrounding times slightly if needed, mark past-midnight stops with isNextDay: true). Return the COMPLETE updated list in "updatedLocations".
      - If the traveler asks for options or ideas (e.g., "I'm tired, suggest a quiet café", "What indie cinemas are nearby?", "Suggest evening ideas"):
        → Return "mode": "suggestions". Return 3 real, route-friendly venues in "suggestedSpots" with exact coordinates, suggested time slots, and why each fits this route so the traveler can add any of them with one click.

      Respond ONLY with valid JSON strictly in English:
      {
        "mode": "updated" | "suggestions",
        "assistantNote": "Friendly, clear 1-2 sentence explanation",
        "updatedLocations": [
          {
            "name": "Venue Name",
            "description": "Concise description",
            "anecdote": "Interesting local detail",
            "duration": "e.g., 45 min",
            "lat": 41.0082,
            "lng": 28.9784,
            "suggestedTime": "16:30 - 17:15",
            "address": "Full street address",
            "category": "gezi|yemek|atistirmalik|kafe|gece|etkinlik|sinema|romantik|alisveris|doga",
            "practicalTip": "Practical tip",
            "transportFromPrev": "Walking or transit estimate from previous stop",
            "isNextDay": false,
            "extraPlaces": ["Nearby bonus 1", "Nearby bonus 2"]
          }
        ],
        "suggestedSpots": [
          {
            "name": "Suggested Venue Name",
            "description": "Why this fits the route and mood",
            "anecdote": "Short local detail",
            "duration": "e.g., 1 hr",
            "lat": 41.0082,
            "lng": 28.9784,
            "suggestedTime": "16:00 - 17:00",
            "address": "Full street address",
            "category": "kafe|sinema|romantik|atistirmalik|gece|yemek|gezi|etkinlik|alisveris|doga",
            "practicalTip": "Practical tip",
            "transportFromPrev": "Walking time from nearest route stop",
            "isNextDay": false,
            "extraPlaces": []
          }
        ]
      }
    `;

    const response = await generateContentWithRetry(prompt, {
      tools: [{ googleSearch: {} }],
    });

    const sources = extractGroundingSources(response);
    const parsed = extractJsonFromText(response.text || "{}");

    const mode = parsed.mode === "suggestions" ? "suggestions" : "updated";
    const updatedLocations =
      mode === "updated" && Array.isArray(parsed.updatedLocations) && parsed.updatedLocations.length > 0
        ? normalizeDayLocations(parsed.updatedLocations, dayStart, districts || city, country)
        : undefined;

    const suggestedSpots =
      Array.isArray(parsed.suggestedSpots) && parsed.suggestedSpots.length > 0
        ? normalizeDayLocations(parsed.suggestedSpots, dayStart, districts || city, country)
        : undefined;

    res.json({
      mode: updatedLocations ? "updated" : "suggestions",
      assistantNote: parsed.assistantNote || "Updated your day plan based on your request.",
      updatedLocations,
      suggestedSpots,
      sources,
    });
  } catch (error: any) {
    console.error("Modify day error:", error);
    res.status(500).json({ error: error.message || "Unable to update this day." });
  }
});

// 3. In-App Deep Place Guide & External Sources (Hybrid: Free English Wikipedia + OSM first, Gemini fallback + 24h cache)
app.post("/api/place-guide", openDataLimiter, async (req, res) => {
  try {
    const { location, arrivalDate } = req.body;
    const city = sanitizeText(req.body?.city, 80);
    const country = sanitizeText(req.body?.country, 80);
    if (!location?.name) {
      return res.status(400).json({ error: "Location details are required." });
    }

    const placeName = sanitizeText(location.name, 140);
    const cacheKey = `en|${placeName}|${city}|${country}`.toLowerCase();
    const cached = placeGuideCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    // Step 1: Try 100% free English Wikipedia + OpenStreetMap (uses zero Gemini quota)
    const freeGuide = await fetchFreePlaceGuide({
      name: placeName,
      description: location.description,
      anecdote: location.anecdote,
      practicalTip: location.practicalTip,
      transportFromPrev: location.transportFromPrev,
      address: location.address,
      lat: typeof location.lat === "number" ? location.lat : undefined,
      lng: typeof location.lng === "number" ? location.lng : undefined,
      city,
      country,
    });
    if (freeGuide) {
      placeGuideCache.set(cacheKey, freeGuide);
      return res.json(freeGuide);
    }

    // Step 2: Fallback to live web-grounded Gemini guide for local venues without Wikipedia pages
    const prompt = `
      Perform a live web search for "${placeName}" (${location.address || `${city || ""}, ${country || ""}`})${
      arrivalDate ? ` keeping the ${arrivalDate} season in mind` : ""
    }.
      Create a concise, accurate, practical visitor guide so the traveler has everything they need right inside the app.

      Respond ONLY with valid JSON strictly in English:
      {
        "summary": "2-3 sentence overview of the venue and what makes it worthwhile",
        "openingHours": "Current opening hours (e.g., Daily 09:00 - 19:00, closed Mondays)",
        "estimatedCost": "Ticket price or typical spend per person (e.g., Free or ~$15)",
        "highlights": ["Must-see highlight 1", "Highlight 2", "Highlight 3"],
        "foodOrDrinkTips": "What to eat, drink, or order inside or right next door",
        "gettingThere": "Nearest metro/tram/bus stop and simple transit directions",
        "bestTimeToVisit": "Best time of day to avoid crowds or enjoy the best atmosphere"
      }
    `;

    const response = await generateContentWithRetry(prompt, {
      tools: [{ googleSearch: {} }],
    });

    const sources = extractGroundingSources(response);
    const parsed = extractJsonFromText(response.text || "{}");

    const guidePayload = {
      summary: parsed.summary || location.description || "",
      openingHours: parsed.openingHours || "Check external sources for the latest opening hours.",
      estimatedCost: parsed.estimatedCost || "Varies",
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights : [],
      foodOrDrinkTips: parsed.foodOrDrinkTips || "",
      gettingThere: parsed.gettingThere || "",
      bestTimeToVisit: parsed.bestTimeToVisit || "",
      sources,
    };
    placeGuideCache.set(cacheKey, guidePayload);
    res.json(guidePayload);
  } catch (error: any) {
    console.error("Place guide error:", error);
    res.status(500).json({ error: error.message || "Failed to load place guide." });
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
    const dateCtx = arrivalDate && departureDate ? ` (${arrivalDate} - ${departureDate})` : "";

    const prompt = `
      A traveler asks the following question about ${contextLoc ? `their trip to "${contextLoc}"${dateCtx}` : "their trip"}:
      "${query}"

      Perform a live web search (Google Search) and provide a clear, direct, source-backed practical answer.

      Respond ONLY with valid JSON strictly in English:
      {
        "answer": "Clear, direct 2-4 sentence answer",
        "bulletPoints": ["Concrete fact/price/hour/venue 1", "Point 2", "Point 3", "Point 4"]
      }
    `;

    const response = await generateContentWithRetry(prompt, {
      tools: [{ googleSearch: {} }],
    });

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
    res.status(500).json({ error: error.message || "Unable to complete research query." });
  }
});

// 5. Nearby Spots Endpoint (Hybrid: Free Komoot Photon / OpenStreetMap first -> Zero Quota; Gemini fallback for nuanced vibe queries)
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

    // Step 1: Query 100% free Photon / OpenStreetMap first (0 Gemini quota!)
    if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
      const osmResult = await fetchFreeNearbyFromOSM({
        lat,
        lng,
        category,
        query,
        city,
        country,
      });

      const minMatchesNeeded = query ? 1 : 2;
      if (osmResult && osmResult.places.length >= minMatchesNeeded) {
        nearbyCache.set(cacheKey, osmResult);
        return res.json(osmResult);
      }
    }

    // Step 2: Fallback to Gemini Search Grounding for descriptive/vibe queries (e.g., "cozy jazz bar")
    const searchExtra = query
      ? `Prioritize venues matching this specific style or name: "${query}".`
      : "";

    const prompt = `
      The traveler is right near "${locationName}" (lat: ${lat || ""}, lng: ${lng || ""}) in "${city || ""}, ${country || ""}".
      Perform a live web search and recommend the 4 best REAL "${category}" places within walking or short driving distance.
      ${searchExtra}

      Category key meanings:
      - restoran: Local restaurant, bistro, dining
      - cafe: Specialty coffee shop, quiet café, bakery, breakfast
      - atistirmalik: Gelato, local pastry, dessert, street food
      - bar: Pub, cocktail bar, wine bar, nightlife
      - sinema: Cinema, indie art-house cinema, theater, live stage
      - benzinlik: Fuel / gas station

      Respond ONLY with valid JSON strictly in English:
      {
        "places": [
          {
            "name": "Real Venue Name",
            "description": "Why it's worth visiting, signature items, atmosphere",
            "distance": "e.g., 220m, ~3 min walk",
            "address": "Full street address",
            "lat": 41.0082,
            "lng": 28.9784,
            "estimatedDuration": "e.g., 30 min or 1 hr"
          }
        ]
      }
    `;

    const response = await generateContentWithRetry(prompt, {
      tools: [{ googleSearch: {} }],
    });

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
    res.status(500).json({ error: error.message || "Failed to find nearby venues." });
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
      return res.status(400).json({ error: "Current venue name is required." });
    }

    const paceRules = getPaceRules(pace);

    const prompt = `
      The traveler wants to swap out "${currentPlaceName}" during their trip to "${districts ? `${districts}, ` : ""}${cities || ""}, ${country || ""}" for a great real alternative nearby.
      - Trip Style: ${travelStyle || "General Highlights"}
      - Pace: ${paceRules.label}
      - Time Slot: ${suggestedTime || "Similar time slot"}
      - Already in itinerary (DO NOT repeat any of these): ${JSON.stringify(existingNames)}

      Recommend one authentic, real alternative in the same area with accurate lat/lng coordinates and address. Respond strictly in English matching the JSON schema.
    `;

    const response = await generateContentWithRetry(prompt, {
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
    });

    if (!response.text) {
      throw new Error("Could not generate an alternative stop.");
    }

    res.json(JSON.parse(response.text));
  } catch (error: any) {
    console.error("Alternative error:", error);
    res.status(500).json({ error: error.message || "Failed to find an alternative stop." });
  }
});

// 7. Expand Itinerary Endpoint (Adds real extra stops per day)
app.post("/api/expand-itinerary", heavyLimiter, async (req, res) => {
  try {
    const { itinerary, travelStyle, cities, country, districts, pace = "hizli" } = req.body;
    if (!itinerary || !Array.isArray(itinerary.days)) {
      return res.status(400).json({ error: "A valid itinerary is required to add more stops." });
    }

    const paceRules = getPaceRules(pace);
    const simplified = itinerary.days.map((d: any) => ({
      dayNumber: d.dayNumber,
      startHour: d.startHour || "09:00",
      endHour: formatExtendedHourLabel(d.endHour || "23:00"),
      existing: d.locations.map((l: any) => ({ name: l.name, time: l.suggestedTime })),
    }));

    const prompt = `
      The traveler wants to pack more experiences into their trip to "${districts ? `${districts}, ` : ""}${cities || ""}, ${country || ""}".
      Trip Style: ${travelStyle || "General Highlights"} | Pace: ${paceRules.label}
      Current days:
      ${JSON.stringify(simplified)}

      For each day, recommend 3 REAL additional stops NOT already in the list that fit naturally along that day's neighborhood flow (e.g., local bakery/gelato, hidden alley/passage, scenic overlook, specialty coffee, or late-night spot).
      Assign a realistic suggestedTime within the day's hours (set isNextDay: true if past 00:00). Respond strictly in English.
    `;

    const response = await generateContentWithRetry(prompt, {
      responseMimeType: "application/json",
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
    });

    const parsed = JSON.parse(response.text || "{}");

    const updatedDays = itinerary.days.map((origDay: any) => {
      const expansion = parsed.days?.find((d: any) => d.dayNumber === origDay.dayNumber);
      const existingNames = new Set(origDay.locations.map((l: any) => l.name.toLowerCase().trim()));
      const fresh = (expansion?.newLocations || [])
        .filter((l: any) => !existingNames.has(l.name.toLowerCase().trim()))
        .map((l: any) => ({ ...l, isVisited: false, isIgnored: false }));

      const merged = normalizeDayLocations(
        [...origDay.locations, ...fresh],
        origDay.startHour || "09:00",
        districts || cities || "",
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

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    try {
      const osrmUrl = `https://router.project-osrm.org/route/v1/${safeProfile}/${coordStr}?overview=full&geometries=geojson`;
      const osrmRes = await fetch(osrmUrl, {
        signal: controller.signal,
        headers: { "User-Agent": "TripPlanner/1.0 (AlpersWorks)" },
      });
      clearTimeout(timeoutId);

      if (!osrmRes.ok) {
        return res.json({ path: null, distanceMeters: 0, durationSeconds: 0 });
      }

      const data: any = await osrmRes.json();
      const route = data?.routes?.[0];
      const rawCoords = route?.geometry?.coordinates;

      if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
        return res.json({ path: null, distanceMeters: 0, durationSeconds: 0 });
      }

      const pathLatLng: [number, number][] = rawCoords.map(
        (pair: [number, number]) => [pair[1], pair[0]]
      );

      const payload = {
        path: pathLatLng,
        distanceMeters: Math.round(route.distance || 0),
        durationSeconds: Math.round(route.duration || 0),
      };

      if (routeGeometryCache.size > 200) {
        const firstKey = routeGeometryCache.keys().next().value;
        if (firstKey) routeGeometryCache.delete(firstKey);
      }
      routeGeometryCache.set(cacheKey, payload);

      return res.json(payload);
    } catch {
      clearTimeout(timeoutId);
      return res.json({ path: null, distanceMeters: 0, durationSeconds: 0 });
    }
  } catch (error) {
    console.error("Route geometry error:", error);
    return res.json({ path: null, distanceMeters: 0, durationSeconds: 0 });
  }
});

// Configure Vite (local dev) or static build (standalone Node) — skipped when running on Vercel Serverless
async function startServer() {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export default app;
