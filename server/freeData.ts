// 100% Free, Zero-API-Key Open Data Providers (OpenStreetMap Overpass + Wikipedia REST API)
// Keeps high-frequency "Çevreyi Keşfet" and "Mekan Rehberi" requests completely free of API quota usage.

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
  const rounded = meters < 1000 ? `${Math.round(meters / 10) * 10}m` : `${(meters / 1000).toFixed(1)} km`;
  if (isFuel || meters > 1800) {
    const driveMins = Math.max(2, Math.round(meters / 450));
    return `${rounded}, ~${driveMins} dk sürüş`;
  }
  const walkMins = Math.max(1, Math.round(meters / 75));
  return `${rounded}, ~${walkMins} dk yürüyüş`;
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
      return "1 Saat";
    case "cafe":
      return "45 Dakika";
    case "atistirmalik":
      return "20 Dakika";
    case "bar":
      return "1.5 Saat";
    case "sinema":
      return "2 Saat";
    case "benzinlik":
      return "10 Dakika";
    default:
      return "45 Dakika";
  }
}

function formatOsmAddress(tags: Record<string, string>, fallbackCity?: string, fallbackCountry?: string): string {
  const street = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");
  const district = tags["addr:suburb"] || tags["addr:district"] || tags["addr:neighbourhood"];
  const city = tags["addr:city"] || fallbackCity;
  const parts = [street, district, city, fallbackCountry].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : [fallbackCity, fallbackCountry].filter(Boolean).join(", ");
}

function describeOsmPlace(tags: Record<string, string>, category: string): string {
  const bits: string[] = [];
  if (tags.brand && tags.brand !== tags.name) {
    bits.push(tags.brand);
  }
  if (tags.cuisine) {
    bits.push(`Mutfak: ${tags.cuisine.replace(/;/g, ", ").replace(/_/g, " ")}`);
  }
  if (tags.opening_hours) {
    bits.push(`Saatler: ${tags.opening_hours}`);
  }
  if (tags.outdoor_seating === "yes") {
    bits.push("Açık alan oturma mevcut");
  }
  if (tags.takeaway === "yes") {
    bits.push("Gel-al uygun");
  }
  if (bits.length > 0) {
    return bits.join(" · ");
  }

  const fallbackByCategory: Record<string, string> = {
    restoran: "Bölgede doğrulanmış yerel restoran.",
    cafe: "Mola ve kahve için yakındaki kafe noktası.",
    atistirmalik: "Hızlı tatlı, fırın veya sokak lezzeti durağı.",
    bar: "Akşam içeceği ve sosyalleşme için yakındaki mekan.",
    sinema: "Yakındaki sinema veya sahne sanatları salonu.",
    benzinlik: "Yakındaki akaryakıt istasyonu.",
  };
  return fallbackByCategory[category] || "Haritada doğrulanmış yakın mekan.";
}

function getPhotonConfig(category: string): { defaultQuery: string; osmTags: string[]; deltaDeg: number } {
  switch (category) {
    case "restoran":
      return { defaultQuery: "restaurant", osmTags: ["amenity:restaurant", "amenity:fast_food"], deltaDeg: 0.025 };
    case "cafe":
      return { defaultQuery: "cafe", osmTags: ["amenity:cafe", "shop:coffee"], deltaDeg: 0.025 };
    case "atistirmalik":
      return {
        defaultQuery: "gelato bakery",
        osmTags: ["amenity:ice_cream", "shop:bakery", "shop:pastry", "amenity:fast_food"],
        deltaDeg: 0.025,
      };
    case "bar":
      return { defaultQuery: "bar pub", osmTags: ["amenity:bar", "amenity:pub", "amenity:nightclub"], deltaDeg: 0.03 };
    case "sinema":
      return { defaultQuery: "cinema", osmTags: ["amenity:cinema", "amenity:theatre"], deltaDeg: 0.05 };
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
        "User-Agent": "TatilPlanlayicisi/1.0",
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
      const addressParts = [street, props.locality || props.district, props.city || city, props.country || country].filter(Boolean);
      const osmLabel = props.osm_value ? String(props.osm_value).replace(/_/g, " ") : "";

      candidates.push({
        name,
        description: osmLabel
          ? `OpenStreetMap üzerinde doğrulanmış ${osmLabel} noktası (${props.locality || props.district || city || "yakın çevre"}).`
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
          title: "OpenStreetMap / Photon Canlı Harita Verisi",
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
        "User-Agent": "TatilPlanlayicisi/1.0",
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
          title: "OpenStreetMap Canlı Harita Verisi",
          uri: `https://www.openstreetmap.org/#map=16/${lat.toFixed(5)}/${lng.toFixed(5)}`,
        },
      ],
    };
  } catch {
    clearTimeout(timeoutId);
    return null;
  }
}

async function searchWikipediaSummary(
  lang: "tr" | "en",
  searchTerm: string
): Promise<{ title: string; extract: string; url: string } | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4500);

  try {
    const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      searchTerm
    )}&srlimit=1&format=json&utf8=1`;
    const searchRes = await fetch(searchUrl, {
      headers: { "User-Agent": "TatilPlanlayicisi/1.0" },
      signal: controller.signal,
    });
    if (!searchRes.ok) {
      clearTimeout(timeoutId);
      return null;
    }
    const searchData: any = await searchRes.json();
    const topHit = searchData?.query?.search?.[0];
    if (!topHit?.title) {
      clearTimeout(timeoutId);
      return null;
    }

    const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
      topHit.title.replace(/ /g, "_")
    )}`;
    const sumRes = await fetch(summaryUrl, {
      headers: { "User-Agent": "TatilPlanlayicisi/1.0" },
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
        "User-Agent": "TatilPlanlayicisi/1.0",
      },
      body: `data=${encodeURIComponent(q)}`,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!res.ok) return null;
    const data: any = await res.json();
    const elements: any[] = Array.isArray(data?.elements) ? data.elements : [];
    const targetLower = (name || "").toLowerCase();
    const match =
      elements.find((e) => {
        const n = String(e?.tags?.name || "").toLowerCase();
        return n && (n.includes(targetLower) || targetLower.includes(n));
      }) || elements[0];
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

  const queryWithCity = [name, city].filter(Boolean).join(" ");
  const [trWiki, osmTags] = await Promise.all([
    searchWikipediaSummary("tr", queryWithCity),
    fetchOsmDetailsForPoint(lat, lng, name),
  ]);

  // Only treat free Wikipedia lookup as a complete hit when we get a genuine Turkish Wikipedia article
  // (keeps the entire guide cleanly in Turkish without mixing languages)
  if (!trWiki) {
    return null;
  }

  const highlights: string[] = [];
  if (anecdote) highlights.push(anecdote);
  if (practicalTip) highlights.push(practicalTip);
  if (osmTags?.cuisine) {
    highlights.push(`Öne çıkan mutfak / tür: ${String(osmTags.cuisine).replace(/;/g, ", ")}`);
  }
  if (osmTags?.wheelchair === "yes") {
    highlights.push("Tekerlekli sandalye erişimine uygun.");
  }

  const sources: { title: string; uri: string }[] = [
    { title: `Vikipedi — ${trWiki.title}`, uri: trWiki.url },
  ];
  if (osmTags?.website && /^https?:\/\//i.test(String(osmTags.website))) {
    sources.push({ title: "Resmi Web Sitesi", uri: String(osmTags.website) });
  }
  if (typeof lat === "number" && typeof lng === "number" && (lat !== 0 || lng !== 0)) {
    sources.push({
      title: "OpenStreetMap Konum Detayı",
      uri: `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lng.toFixed(5)}#map=17/${lat.toFixed(
        5
      )}/${lng.toFixed(5)}`,
    });
  }

  return {
    summary: trWiki.extract || description || "",
    openingHours: osmTags?.opening_hours
      ? String(osmTags.opening_hours)
      : "Ziyaret öncesi resmi siteden güncel saatleri doğrulayabilirsiniz.",
    estimatedCost:
      osmTags?.fee === "no"
        ? "Ücretsiz giriş"
        : osmTags?.charge
        ? String(osmTags.charge)
        : "Döneme göre değişken",
    highlights: highlights.slice(0, 4),
    foodOrDrinkTips:
      "Hemen yakınındaki kafe, tatlıcı ve restoranları kart üzerindeki 'Çevreyi Keşfet' butonuyla ücretsiz listeleyebilirsin.",
    gettingThere:
      transportFromPrev && transportFromPrev !== "Güne başlangıç"
        ? `${transportFromPrev} (${params.address || [city, country].filter(Boolean).join(", ")})`
        : params.address || [city, country].filter(Boolean).join(", "),
    bestTimeToVisit:
      "Kalabalığı azaltmak için sabah erken saatler veya gün batımına yakın saatler genellikle en rahat zamanlardır.",
    sources,
  };
}
