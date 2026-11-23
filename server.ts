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
  message: "Kısa sürede çok fazla rota isteği gönderildi. Lütfen birkaç dakika sonra tekrar deneyin.",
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
const insightsCache = new TtlCache<any>(100, 6 * 60 * 60 * 1000); // 6 hours
const placeGuideCache = new TtlCache<any>(200, 24 * 60 * 60 * 1000); // 24 hours
const nearbyCache = new TtlCache<any>(250, 6 * 60 * 60 * 1000); // 6 hours
const researchCache = new TtlCache<any>(150, 6 * 60 * 60 * 1000); // 6 hours
const itineraryCache = new TtlCache<any>(60, 2 * 60 * 60 * 1000); // 2 hours

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

// Shared Gemini client with required telemetry header
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("API anahtarı yapılandırılmamış. Lütfen ortam değişkenlerini (GEMINI_API_KEY) kontrol edin.");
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

// Active non-deprecated free-tier-friendly models with fast latency and clean retry/fallback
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
        console.warn(`[Rota Servisi] ${modelName} deneme ${attempt} hata:`, errStr.slice(0, 220));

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
    throw new Error("Anlık ücretsiz istek limiti doldu. Lütfen biraz bekleyip tekrar deneyin.");
  }
  if (msg.includes("403") || msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED")) {
    throw new Error("API anahtarı doğrulanamadı. Lütfen ortam değişkenlerini (GEMINI_API_KEY) kontrol edin.");
  }
  throw lastError || new Error("Servis geçici olarak yanıt veremedi. Lütfen tekrar deneyin.");
}

// Extract unique clickable external web sources from Gemini Search Grounding metadata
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
          cleanTitle = "Dış Kaynak";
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
    throw new Error("Yanıt beklenen veri yapısında ayrıştırılamadı.");
  }
}

// Extended hour helpers (supports 24:00 = 00:00 midnight through 29:00 = 05:00 next morning)
function parseExtendedMinutes(timeStr: string): number {
  if (!timeStr) return 9 * 60;
  const clean = String(timeStr).trim();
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

function formatExtendedHourLabel(timeStr: string): string {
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
        label: "Yavaş & Rahat (Chill)",
        stopsPerHour: 0.42,
        minStops: 3,
        maxStops: 8,
        instruction:
          "Tempo YAVAŞ ve RAHAT (Chill): Kullanıcı acele etmek istemiyor. Mekanlarda 1.5–2.5 saat rahatça vakit geçirir, uzun kahvaltılar ve keyifli kahve/yemek molaları verir. Yürüyüşler kısa ve dinlendirici olmalı, gün koşturmacasız akmalı.",
      };
    case "hizli":
      return {
        label: "Hızlı Tempo (Aktif Keşif)",
        stopsPerHour: 0.82,
        minStops: 7,
        maxStops: 15,
        instruction:
          "Tempo HIZLI (Aktif Keşif): Kullanıcı kısa sürede çok şey görmek ve deneyimlemek istiyor. Normalde 1.5 saat süren yerleri 45–60 dakikada verimli gezer, restoranlarda veya büfelerde saatlerini harcamaz (30–45 dk pratik öğünler). Gün içine ana yemek dışında mutlaka dondurmacı, yerel tatlıcı, sokak lezzeti, hızlı kahve veya kısa seyir/fotoğraf noktaları gibi 15–30 dakikalık mini duraklar da serpiştir!",
      };
    case "maraton":
      return {
        label: "Çok Hızlı (Maksimum Deneyim)",
        stopsPerHour: 1.05,
        minStops: 9,
        maxStops: 20,
        instruction:
          "Tempo ÇOK HIZLI (Maksimum Deneyim): Kullanıcının tatili kısa ve mümkün olan en fazla yeri, sokağı ve tadı deneyimlemek istiyor! Ziyaret süreleri dinamik ve verimli (30–45 dk), uzun restoran oturmaları yerine ayaküstü sokak lezzetleri, meşhur dondurmacılar, fırınlar, tatlıcılar, tarihi pasajlar, gizli ara sokaklar ve fotoğraf noktaları peş peşe akıcı şekilde yerleştirilmeli. Gece geç saatlere kadar uzanan günlerde gece mekanları ve geç saat atıştırmalıkları dahil edilmeli.",
      };
    case "orta":
    default:
      return {
        label: "Orta Tempo (Dengeli)",
        stopsPerHour: 0.58,
        minStops: 5,
        maxStops: 11,
        instruction:
          "Tempo ORTA (Dengeli): Klasik dengeli gezi ritmi. Önemli mekanlarda 1–1.5 saat, düzenli öğle ve akşam yemeği molaları, arada 1-2 keyifli kahve veya tatlı durağı.",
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

      // If start time is earlier than day's starting hour (e.g. 00:30 or 02:15 on a day starting at 09:00),
      // it belongs to the late-night continuation (+24h)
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
      suggestedTime: cleanTime || loc.suggestedTime || "Esnek",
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
      ? `${arrivalDate} ile ${departureDate} tarihleri arasında`
      : "önümüzdeki günlerde";

  const prompt = `
    "${locationLabel}" lokasyonu için ${dateRangeText} güncel web araması yap.
    Özellikle şu bilgileri araştır:
    1. Bu tarihlerde (${dateRangeText}) şehirde gerçekleşecek veya devam eden gerçek etkinlikler, konserler, sergiler, festivaller, sokak pazarları, tiyatro/sinema gösterimleri veya sezonluk organizasyonlar. Eğer kesin tarihli etkinlik bulunamazsa, o ay/mevsimde o şehirde bilinen düzenli etkinlikleri ve sergileri belirt.
    2. Havalimanından ulaşım ve şehir içi toplu taşıma kartı / ulaşım özeti.
    3. Bu tarihlerde beklenen mevsimsel hava durumu ve giyim/planlama notu.
    4. Gezginin Google'da aramasına gerek kalmayacak 4 adet çok pratik yerel ipucu (bilet, ödeme, bahşiş, açık olma saatleri, kaçınılması gereken turist tuzakları).

    Yanıtı SADECE aşağıdaki geçerli JSON formatında ve tamamen Türkçe ver (başka açıklama metni ekleme):
    {
      "events": [
        {
          "name": "Etkinlik Adı",
          "dateRange": "Tarih veya dönem bilgisi",
          "venue": "Mekan / Bölge",
          "category": "Konser / Sergi / Festival / Pazar / Gösteri",
          "description": "Kısa ve net 1-2 cümlelik açıklama"
        }
      ],
      "transportSummary": "Şehir içi ulaşım ve kart/bilet hakkında pratik 2 cümle",
      "weatherOrSeasonNote": "Bu tarihlerdeki mevsim ve hava durumu hakkında pratik 1-2 cümle",
      "localTips": ["İpucu 1", "İpucu 2", "İpucu 3", "İpucu 4"]
    }
  `;

  const monthBucket = arrivalDate ? arrivalDate.slice(0, 7) : "any";
  const cacheKey = `${country}|${cities}|${districts || ""}|${monthBucket}`.toLowerCase();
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
    console.warn("[Etkinlik & Dış Kaynak] Güncel araştırma alınamadı:", err);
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
      return res.status(400).json({ error: "Ülke ve şehir bilgileri zorunludur." });
    }

    const itineraryCacheKey = JSON.stringify({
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

    // Determine exact day count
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

    // Build per-day schedule specifications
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
          `- Gün ${d.dayNumber}${d.date ? ` (${d.date})` : ""}: Başlangıç ${d.startHour} → Bitiş ${d.endHourLabel} (Toplam ${d.activeHours} aktif saat, hedef ~${d.targetStops} durak${
            d.isOvernight
              ? " | GECE DEVAMI: 00:00 sonrası bu günün akşamının devamıdır, ertesi sabaha doğru gece açık mekanlar planla"
              : ""
          })`
      )
      .join("\n");

    const prompt = `
      Sen dünyanın şehirlerini gerçekten yürüyerek gezmiş, yerel sokak kültürünü bilen deneyimli bir seyahat planlayıcısısın.
      Kendini bir robot gibi değil, o şehirde gerçekten gezen, acıkan, yorulan, bazen ara sokakta dondurma/tatlı yiyen, gece geç saatlere kadar şehri yaşayabilen gerçek bir birey olarak düşün.

      ### Seyahat Bilgileri:
      - Ülke: ${country}
      - Şehir(ler): ${cities}
      - İlçe / Semt Sınırı: ${districts || "Belirtilmedi (Şehir geneli)"}
      - Tarihler: ${arrivalDate || "Belirtilmedi"} (${arrivalTime || ""}) → ${departureDate || "Belirtilmedi"} (${departureTime || ""})
      - Konaklama: ${accommodation || "Belirtilmedi"}
      - Planlama Tipi: ${planType === "flights" ? "Uçuş saatleri arasındaki net süreye göre" : `${totalDays} günlük plan`}
      - Tatil Konsepti (Öncelik sırasıyla): ${travelStyle || "Genel"}
      ${Array.isArray(travelStyles) && travelStyles.length > 0 ? `- Seçilen Temalar: ${travelStyles.join(" → ")}` : ""}
      - Gezi Temposu: ${paceRules.label}

      ### TEMPO VE RİTİM KURALI (ÇOK ÖNEMLİ):
      ${paceRules.instruction}

      ### GÜN GÜN SAAT AKIŞI VE GECE DEVAMI KURALI (KRİTİK):
      ${daySpecsText}

      SAAT AKIŞI HAKKINDA KESİN KURALLAR:
      1. Her gün KESİNLİKLE kendi başlangıç saatinde (örneğin 09:00 veya 10:00) başlar ve kronolojik olarak ileri akar (sabah → öğle → akşam → gece).
      2. Eğer bir günün bitiş saati "00:00 (Gece Yarısı)" veya "01:00 / 02:00 / 03:00 / 04:00 (Ertesi Gece)" ise, bu gece saatleri O GÜNÜN AKŞAMININ DEVAMIDIR!
         - ASLA gece 03:00'ten başlayıp sabah 09:00'a doğru ters veya saçma bir plan yapma!
         - Doğru örnek: 09:30 → 11:00 → ... → 21:00 → 22:45 → 00:15 → 01:45 → 03:00.
         - 00:00 sonrası duraklar için "isNextDay": true olarak işaretle ve SADECE o saatte gerçekten açık olabilecek yerler öner (kokteyl bar, canlı müzik, pub, gece açık çorbacı/sokak lezzeti, ışıklı gece seyir noktası, gece yürüyüşü, 24 saat açık fırın/kafe).
      3. Uçuş modunda 1. gün iniş saatinden ~1 saat sonra başlar, son gün dönüş uçuşundan ~3.5 saat önce biter (eğer bu saatler makul bir gün akışı oluşturuyorsa dikkate al).

      ### İNSAN ODAKLI DOĞAL PLANLAMA KURALI:
      - Kullanıcı "Yeme-İçme Odaklı" seçmemiş olsa bile (örneğin sadece "Kültür Odaklı" seçse bile), gerçek bir insan 12-18 saat boyunca aç gezmez! Ana odak kesinlikle seçilen konseptte kalmalı, ancak doğal öğle/akşam yemekleri ve (özellikle Hızlı/Çok Hızlı tempoda) pratik kahve, dondurma, yerel tatlı veya sokak lezzeti atıştırmalıklarını rota akışına yakışacak şekilde serpiştir.
      - Her günün duraklarını coğrafi olarak birbirine yakın, yürüyerek veya kısa toplu taşımayla zincir gibi bağlanan mantıklı bir sırayla diz.
      - Her durakta bir önceki duraktan nasıl gidileceğini (transportFromPrev, örn: "6 dk yürüyüş", "Metro M2 · 2 durak") ve gerçekçi bir pratik ipucunu (practicalTip, örn: "Online bilet alırsan 30 dk sıra beklemezsin") yaz.
      ${districts ? `- MUTLAK BÖLGE KURALI: Tüm mekanlar KESİNLİKLE "${districts}" (${cities}, ${country}) sınırları içinde veya yürüme mesafesinde olmalıdır.` : `- MUTLAK BÖLGE KURALI: Tüm mekanlar KESİNLİKLE "${cities}, ${country}" içinde olmalıdır.`}
      ${accommodation ? `- KONAKLAMA BAŞLANGICI: Her günün ilk durağı "${accommodation}" adresine yakın veya oradan kolayca ulaşılan mantıklı bir başlangıç noktası olsun.` : ""}
      - Tüm mekanlar GERÇEK, mevcut ve doğru enlem/boylam (lat, lng) koordinatlarına ve açık adrese sahip olmalıdır. Asla uydurma mekan adı üretme.
      - Her gün için yukarıda belirtilen hedef durak sayısına (targetStops) mutlaka ulaş!

      Yanıtı tamamen Türkçe ve tanımlı JSON şemasına birebir uygun olarak üret.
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
              title: { type: Type.STRING, description: "Güne özel kısa, doğal başlık" },
              color: {
                type: Type.STRING,
                description: "Sadece: blue, emerald, amber, rose, indigo, purple, cyan, violet",
              },
              locations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                    anecdote: { type: Type.STRING, description: "Kısa yerel hikaye veya ilginç detay" },
                    duration: { type: Type.STRING, description: "Örn: 45 Dakika, 1.5 Saat, 20 Dakika" },
                    lat: { type: Type.NUMBER },
                    lng: { type: Type.NUMBER },
                    suggestedTime: { type: Type.STRING, description: "24 saat formatında aralık, örn: 09:30 - 10:30 veya 01:00 - 02:30" },
                    address: { type: Type.STRING },
                    category: {
                      type: Type.STRING,
                      description: "Sadece: gezi, yemek, atistirmalik, kafe, gece, etkinlik, sinema, romantik, alisveris, doga",
                    },
                    practicalTip: { type: Type.STRING, description: "Pratik ziyaret, rezervasyon veya sipariş ipucu" },
                    transportFromPrev: { type: Type.STRING, description: "Önceki duraktan ulaşım (İlk durak için 'Güne başlangıç')" },
                    isNextDay: { type: Type.BOOLEAN, description: "00:00 sonrası ertesi gece saatlerine sarkıyorsa true" },
                    extraPlaces: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: "Yol üstünde göz atılabilecek 2 yakın nokta",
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

    // Run itinerary generation + live web-grounded events/insights in parallel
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
      throw new Error("Rota verisi alınamadı. Lütfen tekrar deneyin.");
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
        title: day.title || `${cities} - Gün ${idx + 1}`,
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
    res.status(500).json({ error: error.message || "Rota oluşturulurken bir hata oluştu." });
  }
});

// 2. Per-Day Natural Language Prompt Editor & Spontaneous Recommender
app.post("/api/modify-day", interactiveLimiter, async (req, res) => {
  try {
    const { day, inputs, pace = "orta" } = req.body;
    const userRequest = sanitizeText(req.body?.userRequest, 400);
    if (!day || !userRequest) {
      return res.status(400).json({ error: "Gün bilgisi ve isteğiniz gereklidir." });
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
      Sen kullanıcının yanında şehri gezen deneyimli bir yerel yol arkadaşısın.
      Kullanıcı ${city}, ${country} ${districts ? `(${districts})` : ""} gezisinin ${day.dayNumber}. gününün ("${day.title}") içine girdi ve anlık bir istek yazdı!

      ### Günün Mevcut Saat Aralığı & Temposu:
      - Başlangıç: ${dayStart} → Bitiş: ${dayEndLabel}
      - Tempo: ${paceRules.label}
      - Genel Tatil Konsepti: ${inputs?.travelStyle || "Genel"} (Not: Kullanıcı kültür seçmiş olsa bile şu an canı romantizm, sinema, sakin kafe, dondurma veya gece mekanı istiyorsa bunu özgürce karşıla!)

      ### Bu Günün Mevcut Durakları:
      ${JSON.stringify(currentStopsSummary)}

      ### Kullanıcının Anlık İsteği:
      "${userRequest.trim()}"

      ### GÖREVİN:
      Güncel web aramasını (Google Search) kullanarak bu günün rotasına coğrafi olarak GERÇEKTEN YAKIN, gerçek mekanlar bul!
      İki moddan uygun olanı seç:
      - Eğer kullanıcı doğrudan rotaya bir şey eklemek, çıkarmak, sırasını/havasını değiştirmek istiyorsa (Örn: "Bu rotaya sinema ekle", "Akşama romantik bir yer ekle", "Arada dondurmacı sıkıştır", "Müzeyi çıkar yerine park koy"):
        → "mode": "updated" döndür. Mevcut durakları koruyarak yeni mekanı/mekanları en mantıklı saat ve coğrafi sıraya yerleştir (saatleri kronolojik akışa göre hafifçe kaydırabilirsin, gece devamı varsa isNextDay: true işaretle). "updatedLocations" dizisinde günün TAM güncel listesini ver!
      - Eğer kullanıcı kararsızsa veya seçenek görmek istiyorsa (Örn: "Yoruldum, bu rotaya uygun sakin kafe öner", "Yakında güzel hangi sinemalar var?", "Akşam ne yapabilirim öner"):
        → "mode": "suggestions" döndür. Mevcut rotaya en uygun 3 gerçek mekanı "suggestedSpots" dizisinde tam koordinatları, önerilen saat aralığı ve neden bu rotaya uyduğu bilgisiyle sun ki kullanıcı tek tıkla istediğini güne ekleyebilsin!

      Yanıtı SADECE aşağıdaki geçerli JSON formatında ve tamamen Türkçe ver:
      {
        "mode": "updated" | "suggestions",
        "assistantNote": "Kullanıcıya samimi, insan gibi 1-2 cümlelik net açıklama",
        "updatedLocations": [
          {
            "name": "Mekan Adı",
            "description": "Kısa açıklama",
            "anecdote": "İlginç detay veya yerel bilgi",
            "duration": "Örn: 45 Dakika",
            "lat": 41.0082,
            "lng": 28.9784,
            "suggestedTime": "16:30 - 17:15",
            "address": "Tam açık adres",
            "category": "gezi|yemek|atistirmalik|kafe|gece|etkinlik|sinema|romantik|alisveris|doga",
            "practicalTip": "Pratik ipucu",
            "transportFromPrev": "Önceki duraktan ulaşım",
            "isNextDay": false,
            "extraPlaces": ["Yakın nokta 1", "Yakın nokta 2"]
          }
        ],
        "suggestedSpots": [
          {
            "name": "Önerilen Mekan Adı",
            "description": "Neden bu rotaya ve ruh haline çok uygun",
            "anecdote": "Kısa yerel detay",
            "duration": "Örn: 1 Saat",
            "lat": 41.0082,
            "lng": 28.9784,
            "suggestedTime": "16:00 - 17:00",
            "address": "Tam açık adres",
            "category": "kafe|sinema|romantik|atistirmalik|gece|yemek|gezi|etkinlik|alisveris|doga",
            "practicalTip": "Pratik ipucu",
            "transportFromPrev": "Rotadaki yakın duraktan yürüyüş süresi",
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
      assistantNote: parsed.assistantNote || "İsteğinize göre gün planı incelendi.",
      updatedLocations,
      suggestedSpots,
      sources,
    });
  } catch (error: any) {
    console.error("Modify day error:", error);
    res.status(500).json({ error: error.message || "Gün güncellenirken bir hata oluştu." });
  }
});

// 3. In-App Deep Place Guide & External Sources (Hybrid: Free Wikipedia + OSM first, Gemini fallback + 24h cache)
app.post("/api/place-guide", openDataLimiter, async (req, res) => {
  try {
    const { location, arrivalDate } = req.body;
    const city = sanitizeText(req.body?.city, 80);
    const country = sanitizeText(req.body?.country, 80);
    if (!location?.name) {
      return res.status(400).json({ error: "Mekan bilgisi gereklidir." });
    }

    const placeName = sanitizeText(location.name, 140);
    const cacheKey = `${placeName}|${city}|${country}`.toLowerCase();
    const cached = placeGuideCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    // Step 1: Try 100% free Turkish Wikipedia + OpenStreetMap (uses zero Gemini quota)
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
      "${placeName}" (${location.address || `${city || ""}, ${country || ""}`}) mekanı hakkında ${
      arrivalDate ? `${arrivalDate} dönemini de göz önüne alarak ` : ""
    }güncel web araması yap.
      Kullanıcının Google'da ayrıca araştırma yapmasına hiç gerek kalmayacak şekilde en net, doğru ve pratik rehberi hazırla.

      Yanıtı SADECE aşağıdaki geçerli JSON formatında ve tamamen Türkçe ver:
      {
        "summary": "Mekan hakkında ziyaretçi yorumları ve güncel durumu özetleyen 2-3 cümle",
        "openingHours": "Güncel çalışma saatleri (örn: Her gün 09:00 - 19:00, Pazartesi kapalı)",
        "estimatedCost": "Giriş ücreti veya ortalama kişi başı harcama (örn: Ücretsiz veya ~15€)",
        "highlights": ["Mutlaka görülmesi/yapılması gereken 1", "Detay 2", "Detay 3"],
        "foodOrDrinkTips": "İçeride veya hemen yanında ne yenir / ne içilir / ne denenmeli",
        "gettingThere": "Toplu taşıma durağı (metro/tramvay/otobüs) ve pratik ulaşım tarifi",
        "bestTimeToVisit": "Kalabalıktan kaçmak veya en iyi atmosfer için ideal saat/ipucu"
      }
    `;

    const response = await generateContentWithRetry(prompt, {
      tools: [{ googleSearch: {} }],
    });

    const sources = extractGroundingSources(response);
    const parsed = extractJsonFromText(response.text || "{}");

    const guidePayload = {
      summary: parsed.summary || location.description || "",
      openingHours: parsed.openingHours || "Güncel saat bilgisi dış kaynaklardan kontrol edilebilir.",
      estimatedCost: parsed.estimatedCost || "Değişken",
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
    res.status(500).json({ error: error.message || "Mekan rehberi yüklenemedi." });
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
      return res.status(400).json({ error: "Arama sorusu gereklidir." });
    }

    const cacheKey = `${query}|${city}|${country}`.toLowerCase();
    const cached = researchCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const contextLoc = [city, country].filter(Boolean).join(", ");
    const dateCtx = arrivalDate && departureDate ? ` (${arrivalDate} - ${departureDate})` : "";

    const prompt = `
      Kullanıcı ${contextLoc ? `"${contextLoc}"${dateCtx} seyahati` : "seyahati"} hakkında şu soruyu soruyor:
      "${query}"

      Güncel web araması (Google Search) yaparak net, doğrudan, kaynaklara dayalı ve pratik bir yanıt ver.

      Yanıtı SADECE aşağıdaki geçerli JSON formatında ve tamamen Türkçe ver:
      {
        "answer": "Doğrudan, net ve kapsamlı 2-4 cümlelik yanıt",
        "bulletPoints": ["Somut bilgi/fiyat/saat/mekan maddesi 1", "Madde 2", "Madde 3", "Madde 4"]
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
    res.status(500).json({ error: error.message || "Araştırma sonucu alınamadı." });
  }
});

// 5. Nearby Spots Endpoint (Hybrid: Free OpenStreetMap Overpass first -> Zero Quota; Gemini fallback for nuanced vibe queries)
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
      return res.status(400).json({ error: "Lokasyon adı ve kategori bilgisi gereklidir." });
    }

    const latKey = Number.isFinite(lat) ? lat.toFixed(3) : "0";
    const lngKey = Number.isFinite(lng) ? lng.toFixed(3) : "0";
    const cacheKey = `${category}|${query}|${latKey}|${lngKey}|${city}`.toLowerCase();
    const cached = nearbyCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    // Step 1: Query 100% free OpenStreetMap Overpass API first (0 Gemini quota!)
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

    // Step 2: Fallback to Gemini Search Grounding for descriptive/vibe queries (e.g. "cozy jazz bar")
    const searchExtra = query
      ? `Kullanıcı özellikle "${query}" tarzında veya isminde yerler arıyor, sonuçları buna göre önceliklendir.`
      : "";

    const prompt = `
      Kullanıcı "${city || ""}, ${country || ""}" konumundaki "${locationName}" (enlem: ${lat || ""}, boylam: ${lng || ""}) durağının hemen yakınında.
      Güncel web araması yaparak bu noktaya yürüme/kısa sürüş mesafesindeki en iyi 4 adet GERÇEK "${category}" mekanını bul.
      ${searchExtra}

      Kategori açıklamaları:
      - restoran: Yerel lokanta, restoran, akşam yemeği
      - cafe: Nitelikli kahveci, sakin kafe, fırın, kahvaltı
      - atistirmalik: Dondurmacı, yerel tatlıcı, sokak lezzeti, hızlı atıştırmalık
      - bar: Pub, kokteyl bar, şarap evi, gece mekanı
      - sinema: Sinema, bağımsız sanat sineması, tiyatro veya gösteri mekanı
      - benzinlik: Akaryakıt istasyonu ve market

      Yanıtı SADECE aşağıdaki geçerli JSON formatında ve tamamen Türkçe ver:
      {
        "places": [
          {
            "name": "Gerçek Mekan Adı",
            "description": "Neden tercih edilmeli, neyi meşhur, ortamı nasıl",
            "distance": "Örn: 220m, 3 dk yürüyüş",
            "address": "Tam açık adres",
            "lat": 41.0082,
            "lng": 28.9784,
            "estimatedDuration": "Örn: 30 Dakika veya 1 Saat"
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
    res.status(500).json({ error: error.message || "Yakın mekanlar aranırken hata oluştu." });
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
      return res.status(400).json({ error: "Mevcut mekan adı gereklidir." });
    }

    const paceRules = getPaceRules(pace);

    const prompt = `
      Kullanıcı "${districts ? `${districts}, ` : ""}${cities || ""}, ${country || ""}" gezisindeki "${currentPlaceName}" durağına gitmek istemiyor ve yerine farklı, gerçek bir alternatif istiyor.
      - Konsept: ${travelStyle || "Genel"}
      - Tempo: ${paceRules.label}
      - Saat aralığı: ${suggestedTime || "Benzer saat aralığı"}
      - Zaten planda olan (ASLA tekrar önerme) mekanlar: ${JSON.stringify(existingNames)}

      Aynı bölgede/semtte, gerçek koordinatları ve adresi olan harika bir alternatif mekan öner. Yanıtı Türkçe ve JSON şemasına uygun döndür.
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
      throw new Error("Alternatif mekan üretilemedi.");
    }

    res.json(JSON.parse(response.text));
  } catch (error: any) {
    console.error("Alternative error:", error);
    res.status(500).json({ error: error.message || "Alternatif üretilirken hata oluştu." });
  }
});

// 7. Expand Itinerary Endpoint (Adds real extra stops per day without fake templates)
app.post("/api/expand-itinerary", heavyLimiter, async (req, res) => {
  try {
    const { itinerary, travelStyle, cities, country, districts, pace = "hizli" } = req.body;
    if (!itinerary || !Array.isArray(itinerary.days)) {
      return res.status(400).json({ error: "Geliştirilecek geçerli bir rota bulunamadı." });
    }

    const paceRules = getPaceRules(pace);
    const simplified = itinerary.days.map((d: any) => ({
      dayNumber: d.dayNumber,
      startHour: d.startHour || "09:00",
      endHour: formatExtendedHourLabel(d.endHour || "23:00"),
      existing: d.locations.map((l: any) => ({ name: l.name, time: l.suggestedTime })),
    }));

    const prompt = `
      Kullanıcı "${districts ? `${districts}, ` : ""}${cities || ""}, ${country || ""}" gezisini daha yoğun ve dopdolu hale getirmek istiyor.
      Konsept: ${travelStyle || "Genel"} | Tempo: ${paceRules.label}
      Mevcut günler:
      ${JSON.stringify(simplified)}

      Her gün için mevcut listede OLMAYAN, o günün güzergahına yakın 3 adet GERÇEK ek durak (kısa tatlı/dondurma/sokak lezzeti, gizli sokak/pasaj, seyir noktası veya geç saat mekanı) öner.
      Her yeni durak için günün saat aralığına uyan gerçekçi bir suggestedTime (gece 00:00 sonrası ise isNextDay: true) ver.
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
    res.status(500).json({ error: error.message || "Rota genişletilirken bir hata oluştu." });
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
        headers: { "User-Agent": "TatilPlanlayicisi/1.0" },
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

      // Convert GeoJSON [lng, lat] to Leaflet [lat, lng]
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
