// 100% Free, Zero-API-Key Open Data Providers (Komoot Photon + OpenStreetMap Overpass + Wikipedia REST API)
// Keeps high-frequency "Nearby Spots" and "Place Guide" requests completely free of API quota usage.

export interface FreeNearbyPlace {
  name: string;
  description: string;
  distance: string;
  address: string;
  lat: number;
  lng: number;
  estimatedDuration: string;
}

export interface FreePlaceGuide {
  summary: string;
  openingHours: string;
  estimatedCost: string;
  highlights: string[];
  foodOrDrinkTips: string;
  gettingThere: string;
  bestTimeToVisit: string;
  sources: { title: string; uri: string }[];
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistanceLabel(meters: number, isFuel: boolean): string {
  const rounded =
    meters < 1000 ? `${Math.round(meters / 10) * 10}m` : `${(meters / 1000).toFixed(1)} km`;
  if (isFuel || meters > 1800) {
    const driveMins = Math.max(2, Math.round(meters / 450));
    return `${rounded}, ~${driveMins} min drive`;
  }
  const walkMins = Math.max(1, Math.round(meters / 75));
  return `${rounded}, ~${walkMins} min walk`;
}

function buildOverpassCategoryFilter(category: string, radius: number, lat: number, lng: number): string {
  const around = `around:${radius},${lat.toFixed(6)},${lng.toFixed(6)}`;
  switch (category) {
    case "restoran":
      return `nwr["amenity"~"^(restaurant|fast_food|food_court)$"](${around});`;
    case "cafe":
      return `nwr["amenity"~"^(cafe|coffee_shop)$"](${around});nwr["shop"="coffee"](${around});`;
    case "atistirmalik":
      return `nwr["amenity"~"^(ice_cream|fast_food)$"](${around});nwr["shop"~"^(bakery|pastry|confectionery|ice_cream)$"](${around});`;
    case "bar":
      return `nwr["amenity"~"^(bar|pub|nightclub|biergarten)$"](${around});`;
    case "sinema":
      return `nwr["amenity"~"^(cinema|theatre)$"](${around});`;
    case "benzinlik":
      return `nwr["amenity"="fuel"](${around});`;
    default:
      return `nwr["amenity"~"^(restaurant|cafe|bar)$"](${around});`;
  }
}

function defaultDurationForCategory(category: string): string {
  switch (category) {
    case "restoran":
      return "1 hr";
    case "cafe":
      return "45 min";
    case "atistirmalik":
      return "20 min";
    case "bar":
      return "1.5 hrs";
    case "sinema":
      return "2 hrs";
    case "benzinlik":
      return "10 min";
    default:
      return "45 min";
  }
}

function formatOsmAddress(
  tags: Record<string, string>,
  fallbackCity?: string,
  fallbackCountry?: string
): string {
  const street = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");
  const district = tags["addr:suburb"] || tags["addr:district"] || tags["addr:neighbourhood"];
  const city = tags["addr:city"] || fallbackCity;
  const parts = [street, district, city, fallbackCountry].filter(Boolean);
  return parts.length > 0
    ? parts.join(", ")
    : [fallbackCity, fallbackCountry].filter(Boolean).join(", ");
}

function describeOsmPlace(tags: Record<string, string>, category: string): string {
  const bits: string[] = [];
  if (tags.brand && tags.brand !== tags.name) {
    bits.push(tags.brand);
  }
  if (tags.cuisine) {
    bits.push(`Cuisine: ${tags.cuisine.replace(/;/g, ", ").replace(/_/g, " ")}`);
  }
  if (tags.opening_hours) {
    bits.push(`Hours: ${tags.opening_hours}`);
  }
  if (tags.outdoor_seating === "yes") {
    bits.push("Outdoor seating");
  }
  if (tags.takeaway === "yes") {
    bits.push("Takeaway available");
  }
  if (bits.length > 0) {
    return bits.join(" · ");
  }

  const fallbackByCategory: Record<string, string> = {
    restoran: "Verified local restaurant in the area.",
    cafe: "Nearby cafe ideal for coffee and a short break.",
    atistirmalik: "Quick stop for gelato, bakery treats, or street food.",
    bar: "Nearby spot for evening drinks and nightlife.",
    sinema: "Nearby cinema or performing arts venue.",
    benzinlik: "Nearby fuel station.",
  };
  return fallbackByCategory[category] || "Verified nearby place on OpenStreetMap.";
}

function getPhotonConfig(category: string): {
  defaultQuery: string;
  osmTags: string[];
  deltaDeg: number;
} {
  switch (category) {
    case "restoran":
      return {
        defaultQuery: "restaurant",
        osmTags: ["amenity:restaurant", "amenity:fast_food"],
        deltaDeg: 0.025,
      };
    case "cafe":
      return { defaultQuery: "cafe", osmTags: ["amenity:cafe", "shop:coffee"], deltaDeg: 0.025 };
    case "atistirmalik":
      return {
        defaultQuery: "bakery",
        osmTags: ["amenity:ice_cream", "shop:bakery", "shop:pastry", "amenity:fast_food"],
        deltaDeg: 0.025,
      };
    case "bar":
      return {
        defaultQuery: "bar pub",
        osmTags: ["amenity:bar", "amenity:pub", "amenity:nightclub"],
        deltaDeg: 0.03,
      };
    case "sinema":
      return {
        defaultQuery: "cinema",
        osmTags: ["amenity:cinema", "amenity:theatre"],
        deltaDeg: 0.05,
      };
    case "benzinlik":
      return { defaultQuery: "petrol", osmTags: ["amenity:fuel"], deltaDeg: 0.06 };
    default:
      return { defaultQuery: "cafe", osmTags: ["amenity:cafe", "amenity:restaurant"], deltaDeg: 0.025 };
  }
}

async function fetchNearbyFromPhoton(params: {
  lat: number;
  lng: number;
  category: string;
  query?: string;
  city?: string;
  country?: string;
}): Promise<{ places: FreeNearbyPlace[]; sources: { title: string; uri: string }[] } | null> {
  const { lat, lng, category, query = "", city, country } = params;
  const cfg = getPhotonConfig(category);
  const delta = query.trim() ? Math.max(cfg.deltaDeg, 0.05) : cfg.deltaDeg;
  const minLon = (lng - delta).toFixed(5);
  const minLat = (lat - delta).toFixed(5);
  const maxLon = (lng + delta).toFixed(5);
  const maxLat = (lat + delta).toFixed(5);

  const searchQ = query.trim() || cfg.defaultQuery;
  const qs = new URLSearchParams({
    q: searchQ,
    lat: lat.toFixed(6),
    lon: lng.toFixed(6),
    bbox: `${minLon},${minLat},${maxLon},${maxLat}`,
    limit: "12",
  });
  for (const tag of cfg.osmTags) {
    qs.append("osm_tag", tag);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4500);

  try {
    const res = await fetch(`https://photon.komoot.io/api/?${qs.toString()}`, {
      headers: {
        Accept: "application/json",
        "User-Agent": "TripPlannerAlpersWorks/1.0",
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!res.ok) return null;

    const data: any = await res.json();
    const features: any[] = Array.isArray(data?.features) ? data.features : [];
    const seen = new Set<string>();
    const candidates: (FreeNearbyPlace & { _meters: number })[] = [];

    for (const f of features) {
      const props = f?.properties || {};
      const coords = f?.geometry?.coordinates;
      const name = String(props.name || "").trim();
      if (!name || !Array.isArray(coords) || coords.length < 2) continue;

      const pLng = Number(coords[0]);
      const pLat = Number(coords[1]);
      if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) continue;

      const norm = name.toLowerCase();
      if (seen.has(norm)) continue;
      seen.add(norm);

      const meters = haversineMeters(lat, lng, pLat, pLng);
      const maxMeters = category === "benzinlik" || category === "sinema" || query.trim() ? 6500 : 3000;
      if (meters > maxMeters) continue;

      const street = [props.street, props.housenumber].filter(Boolean).join(" ");
      const addressParts = [
        street,
        props.locality || props.district,
        props.city || city,
        props.country || country,
      ].filter(Boolean);
      const osmLabel = props.osm_value ? String(props.osm_value).replace(/_/g, " ") : "";

      candidates.push({
        name,
        description: osmLabel
          ? `Verified ${osmLabel} on OpenStreetMap (${props.locality || props.district || city || "nearby"}).`
          : describeOsmPlace({}, category),
        distance: formatDistanceLabel(meters, category === "benzinlik"),
        address: addressParts.join(", "),
        lat: Number(pLat.toFixed(6)),
        lng: Number(pLng.toFixed(6)),
        estimatedDuration: defaultDurationForCategory(category),
        _meters: meters,
      });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a._meters - b._meters);

    return {
      places: candidates.slice(0, 5).map(({ _meters, ...p }) => p),
      sources: [
        {
          title: "OpenStreetMap / Photon Live Map Data",
          uri: `https://www.openstreetmap.org/#map=16/${lat.toFixed(5)}/${lng.toFixed(5)}`,
        },
      ],
    };
  } catch {
    clearTimeout(timeoutId);
    return null;
  }
}

export async function fetchFreeNearbyFromOSM(params: {
  lat: number;
  lng: number;
  category: string;
  query?: string;
  city?: string;
  country?: string;
}): Promise<{ places: FreeNearbyPlace[]; sources: { title: string; uri: string }[] } | null> {
  const { lat, lng, category, query = "", city, country } = params;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    return null;
  }

  // Fast Path 1: Komoot Photon OSM Search (~200ms, 100% free, zero API key)
  const photonResult = await fetchNearbyFromPhoton(params);
  if (photonResult && photonResult.places.length > 0) {
    return photonResult;
  }

  // Fallback Path 2: Overpass API
  const trimmedQuery = query.trim().toLowerCase();
  const radius = category === "benzinlik" || category === "sinema" || trimmedQuery ? 2500 : 1000;
  const filter = buildOverpassCategoryFilter(category, radius, lat, lng);
  const overpassQuery = `[out:json][timeout:5];(${filter});out center 25;`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent": "TripPlannerAlpersWorks/1.0",
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) return null;
    const data: any = await response.json();
    const elements: any[] = Array.isArray(data?.elements) ? data.elements : [];

    const seenNames = new Set<string>();
    const candidates: (FreeNearbyPlace & { _meters: number; _score: number })[] = [];

    for (const el of elements) {
      const tags: Record<string, string> = el?.tags || {};
      const name = (tags.name || tags.brand || "").trim();
      if (!name) continue;

      const normName = name.toLowerCase();
      if (seenNames.has(normName)) continue;

      const pLat = typeof el.lat === "number" ? el.lat : el?.center?.lat;
      const pLng = typeof el.lon === "number" ? el.lon : el?.center?.lon;
      if (typeof pLat !== "number" || typeof pLng !== "number") continue;

      const searchableText = [
        name,
        tags.brand,
        tags.operator,
        tags.cuisine,
        tags.description,
        tags.amenity,
        tags.shop,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      let queryScore = 0;
      if (trimmedQuery) {
        const tokens = trimmedQuery.split(/\s+/).filter((t) => t.length >= 2);
        const matchesAll = tokens.every((t) => searchableText.includes(t));
        const matchesAny = tokens.some((t) => searchableText.includes(t));
        if (!matchesAny) continue;
        queryScore = matchesAll ? 100 : 40;
      }

      seenNames.add(normName);
      const meters = haversineMeters(lat, lng, pLat, pLng);

      const richness =
        (tags.opening_hours ? 10 : 0) +
        (tags.cuisine ? 8 : 0) +
        (tags["addr:street"] ? 6 : 0) +
        (tags.website ? 5 : 0);

      candidates.push({
        name,
        description: describeOsmPlace(tags, category),
        distance: formatDistanceLabel(meters, category === "benzinlik"),
        address: formatOsmAddress(tags, city, country),
        lat: Number(pLat.toFixed(6)),
        lng: Number(pLng.toFixed(6)),
        estimatedDuration: defaultDurationForCategory(category),
        _meters: meters,
        _score: queryScore + richness - meters / 250,
      });
    }

    if (candidates.length === 0) {
      return null;
    }

    candidates.sort((a, b) => b._score - a._score);
    const topPlaces: FreeNearbyPlace[] = candidates
      .slice(0, 5)
      .map(({ _meters, _score, ...place }) => place);

    return {
      places: topPlaces,
      sources: [
        {
          title: "OpenStreetMap Live Map Data",
          uri: `https://www.openstreetmap.org/#map=16/${lat.toFixed(5)}/${lng.toFixed(5)}`,
        },
      ],
    };
  } catch {
    clearTimeout(timeoutId);
    return null;
  }
}

const WIKI_STOP_WORDS = new Set([
  "the",
  "of",
  "and",
  "in",
  "at",
  "to",
  "for",
  "la",
  "le",
  "les",
  "de",
  "del",
  "della",
  "di",
  "da",
  "al",
  "el",
  "il",
  "lo",
  "der",
  "die",
  "das",
  "san",
  "saint",
  "st",
  "new",
  "old",
  "city",
  "town",
  "culture",
  "history",
  "list",
  "restaurant",
  "trattoria",
  "osteria",
  "pizzeria",
  "cafe",
  "coffee",
  "bar",
  "pub",
  "hotel",
  "bakery",
  "gelateria",
]);

function normalizeWikiTokens(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function isRelevantWikiTitle(
  placeName: string,
  wikiTitle: string,
  city?: string,
  country?: string
): boolean {
  const normPlace = normalizeWikiTokens(placeName).join(" ");
  const normTitle = normalizeWikiTokens(wikiTitle).join(" ");
  if (!normPlace || !normTitle) return false;

  // Exact or direct substring match of the full place name (excluding generic city/country names)
  const cityNorm = city ? normalizeWikiTokens(city).join(" ") : "";
  const countryNorm = country ? normalizeWikiTokens(country).join(" ") : "";
  if (normTitle === cityNorm || normTitle === countryNorm) return false;
  if (normTitle.startsWith("culture of ") || normTitle.startsWith("history of ") || normTitle.startsWith("list of ")) {
    return false;
  }

  if (normTitle === normPlace) return true;
  if (normPlace.length >= 5 && (normTitle.includes(normPlace) || normPlace.includes(normTitle))) {
    // Ensure a short generic title like "Rome" or "Pizza" doesn't match a full venue name
    const titleTokens = normalizeWikiTokens(wikiTitle).filter((t) => !WIKI_STOP_WORDS.has(t));
    if (titleTokens.length === 0) return false;
    if (titleTokens.length === 1 && (titleTokens[0] === cityNorm || titleTokens[0] === countryNorm)) {
      return false;
    }
    return true;
  }

  const cityTokens = new Set(normalizeWikiTokens(city || ""));
  const countryTokens = new Set(normalizeWikiTokens(country || ""));
  const placeDistinctive = normalizeWikiTokens(placeName).filter(
    (t) => !WIKI_STOP_WORDS.has(t) && !cityTokens.has(t) && !countryTokens.has(t)
  );
  const titleTokens = new Set(normalizeWikiTokens(wikiTitle));

  if (placeDistinctive.length === 0) return false;

  const matchedCount = placeDistinctive.filter((t) => titleTokens.has(t)).length;
  const overlapRatio = matchedCount / placeDistinctive.length;
  return matchedCount >= 1 && overlapRatio >= 0.5;
}

async function searchWikipediaSummary(
  lang: "en",
  placeName: string,
  city?: string,
  country?: string
): Promise<{ title: string; extract: string; url: string } | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4500);
  const searchTerm = [placeName, city].filter(Boolean).join(" ");

  try {
    const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      searchTerm
    )}&srlimit=5&format=json&utf8=1`;
    const searchRes = await fetch(searchUrl, {
      headers: { "User-Agent": "TripPlannerAlpersWorks/1.0" },
      signal: controller.signal,
    });
    if (!searchRes.ok) {
      clearTimeout(timeoutId);
      return null;
    }
    const searchData: any = await searchRes.json();
    const hits: any[] = Array.isArray(searchData?.query?.search) ? searchData.query.search : [];
    const topHit = hits.find(
      (h) => typeof h?.title === "string" && isRelevantWikiTitle(placeName, h.title, city, country)
    );
    if (!topHit?.title) {
      clearTimeout(timeoutId);
      return null;
    }

    const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
      topHit.title.replace(/ /g, "_")
    )}`;
    const sumRes = await fetch(summaryUrl, {
      headers: { "User-Agent": "TripPlannerAlpersWorks/1.0" },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!sumRes.ok) return null;
    const sumData: any = await sumRes.json();
    if (!sumData?.extract || sumData.type === "disambiguation") {
      return null;
    }

    return {
      title: sumData.title || topHit.title,
      extract: String(sumData.extract).trim(),
      url:
        sumData?.content_urls?.desktop?.page ||
        `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(topHit.title.replace(/ /g, "_"))}`,
    };
  } catch {
    clearTimeout(timeoutId);
    return null;
  }
}

async function fetchOsmDetailsForPoint(lat?: number, lng?: number, name?: string) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    return null;
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3500);

  try {
    const q = `[out:json][timeout:4];nwr(around:120,${Number(lat).toFixed(6)},${Number(lng).toFixed(
      6
    )})["name"];out tags 15;`;
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent": "TripPlannerAlpersWorks/1.0",
      },
      body: `data=${encodeURIComponent(q)}`,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!res.ok) return null;
    const data: any = await res.json();
    const elements: any[] = Array.isArray(data?.elements) ? data.elements : [];
    const targetLower = (name || "").trim().toLowerCase();
    if (!targetLower) return null;
    const match = elements.find((e) => {
      const n = String(e?.tags?.name || "").trim().toLowerCase();
      return n && (n.includes(targetLower) || targetLower.includes(n));
    });
    return match?.tags || null;
  } catch {
    clearTimeout(timeoutId);
    return null;
  }
}

export async function fetchFreePlaceGuide(params: {
  name: string;
  description?: string;
  anecdote?: string;
  practicalTip?: string;
  transportFromPrev?: string;
  address?: string;
  lat?: number;
  lng?: number;
  city?: string;
  country?: string;
}): Promise<FreePlaceGuide | null> {
  const { name, description, anecdote, practicalTip, transportFromPrev, lat, lng, city, country } =
    params;

  const [enWiki, osmTags] = await Promise.all([
    searchWikipediaSummary("en", name, city, country),
    fetchOsmDetailsForPoint(lat, lng, name),
  ]);

  if (!enWiki) {
    return null;
  }

  const highlights: string[] = [];
  if (anecdote) highlights.push(anecdote);
  if (practicalTip) highlights.push(practicalTip);
  if (osmTags?.cuisine) {
    highlights.push(`Featured cuisine / style: ${String(osmTags.cuisine).replace(/;/g, ", ")}`);
  }
  if (osmTags?.wheelchair === "yes") {
    highlights.push("Wheelchair accessible.");
  }

  const sources: { title: string; uri: string }[] = [
    { title: `Wikipedia — ${enWiki.title}`, uri: enWiki.url },
  ];
  if (osmTags?.website && /^https?:\/\//i.test(String(osmTags.website))) {
    sources.push({ title: "Official Website", uri: String(osmTags.website) });
  }
  if (typeof lat === "number" && typeof lng === "number" && (lat !== 0 || lng !== 0)) {
    sources.push({
      title: "OpenStreetMap Location Details",
      uri: `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lng.toFixed(5)}#map=17/${lat.toFixed(
        5
      )}/${lng.toFixed(5)}`,
    });
  }

  const isStartNote =
    !transportFromPrev ||
    transportFromPrev === "Start of day" ||
    transportFromPrev === "Güne başlangıç";

  return {
    summary: enWiki.extract || description || "",
    openingHours: osmTags?.opening_hours
      ? String(osmTags.opening_hours)
      : "Verify current opening hours on the official website before visiting.",
    estimatedCost:
      osmTags?.fee === "no"
        ? "Free entry"
        : osmTags?.charge
        ? String(osmTags.charge)
        : "Varies by season / ticket type",
    highlights: highlights.slice(0, 4),
    foodOrDrinkTips:
      "Use the 'Nearby Spots' button on this stop card to browse cafés, desserts, and restaurants right around the corner.",
    gettingThere: !isStartNote
      ? `${transportFromPrev} (${params.address || [city, country].filter(Boolean).join(", ")})`
      : params.address || [city, country].filter(Boolean).join(", "),
    bestTimeToVisit:
      "Early mornings or late afternoons near sunset typically offer smaller crowds and better light.",
    sources,
  };
}

function normalizeGeoText(val: string): string {
  return val
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/İ/g, "i")
    .toLowerCase()
    .trim();
}

export async function searchLocationsFromPhoton(params: {
  query: string;
  type: "city" | "district";
  country?: string;
  city?: string;
}): Promise<string[]> {
  const { query, type, country = "", city = "" } = params;
  const cleanQ = query.trim();
  if (cleanQ.length < 2) return [];

  const searchText =
    type === "district"
      ? [cleanQ, city, country].filter(Boolean).join(", ")
      : [cleanQ, country].filter(Boolean).join(", ");

  const qs = new URLSearchParams({
    q: searchText,
    limit: "10",
    lang: "en",
  });

  const tags =
    type === "district"
      ? [
          "place:suburb",
          "place:neighbourhood",
          "place:quarter",
          "place:district",
          "place:borough",
          "place:locality",
          "boundary:administrative",
        ]
      : ["place:city", "place:town", "place:village", "place:municipality", "place:island"];
  for (const tag of tags) {
    qs.append("osm_tag", tag);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3500);

  try {
    const res = await fetch(`https://photon.komoot.io/api/?${qs.toString()}`, {
      headers: {
        Accept: "application/json",
        "User-Agent": "TripPlannerAlpersWorks/1.0",
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!res.ok) return [];

    const data: any = await res.json();
    const features: any[] = Array.isArray(data?.features) ? data.features : [];
    const targetCountry = normalizeGeoText(country);
    const targetCity = normalizeGeoText(city);

    const seen = new Set<string>();
    const results: string[] = [];

    for (const f of features) {
      const props = f?.properties || {};
      const name = String(props.name || "").trim();
      if (!name) continue;

      const fCountry = normalizeGeoText(String(props.country || ""));
      if (targetCountry && fCountry) {
        const countryMatches =
          fCountry === targetCountry ||
          fCountry.includes(targetCountry) ||
          targetCountry.includes(fCountry) ||
          (targetCountry === "turkey" && fCountry.includes("turkiye")) ||
          (targetCountry === "czechia" && fCountry.includes("czech")) ||
          (targetCountry === "united states" && (fCountry.includes("united states") || fCountry === "usa")) ||
          (targetCountry === "united kingdom" && (fCountry.includes("united kingdom") || fCountry === "uk"));
        if (!countryMatches) continue;
      }

      if (type === "district" && targetCity) {
        const areaContext = normalizeGeoText(
          [props.city, props.county, props.state, props.district].filter(Boolean).join(" ")
        );
        if (areaContext && !areaContext.includes(targetCity)) {
          continue;
        }
        if (normalizeGeoText(name) === targetCity) continue;
      }

      const norm = normalizeGeoText(name);
      if (seen.has(norm)) continue;
      seen.add(norm);
      results.push(name);
      if (results.length >= 8) break;
    }

    return results;
  } catch {
    clearTimeout(timeoutId);
    return [];
  }
}
