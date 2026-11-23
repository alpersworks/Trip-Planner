import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { LocationDetails } from "../types";
import { Layers, ZoomIn, ZoomOut, Maximize2 } from "lucide-react";

export interface RouteMetrics {
  distanceMeters: number;
  durationSeconds: number;
  isStreetRouted: boolean;
}

interface InteractiveMapProps {
  locations: {
    location: LocationDetails;
    dayNumber: number;
    color: string;
    index: number;
  }[];
  activeLocation: LocationDetails | null;
  onSelectLocation: (loc: LocationDetails) => void;
  selectedDay: number | "all" | "saved";
  onRouteMetricsChange?: (metrics: RouteMetrics | null) => void;
}

type TileStyleKey = "osm" | "voyager" | "satellite";

const DAY_COLORS: Record<string, string> = {
  emerald: "#059669",
  amber: "#d97706",
  rose: "#e11d48",
  indigo: "#4f46e5",
  purple: "#7c3aed",
  cyan: "#0891b2",
  violet: "#6d28d9",
  blue: "#2563eb",
};

// 100% Free, Zero-API-Key Map Tile Providers
const TILE_LAYERS: Record<
  TileStyleKey,
  { label: string; url: string; attribution: string; maxZoom: number }
> = {
  osm: {
    label: "OpenStreetMap",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19,
  },
  voyager: {
    label: "Modern",
    url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
    attribution: "&copy; OpenStreetMap &copy; CARTO",
    maxZoom: 19,
  },
  satellite: {
    label: "Uydu",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "&copy; Esri World Imagery",
    maxZoom: 18,
  },
};

const TILE_ORDER: TileStyleKey[] = ["osm", "voyager", "satellite"];

export default function InteractiveMap({
  locations,
  activeLocation,
  onSelectLocation,
  selectedDay,
  onRouteMetricsChange,
}: InteractiveMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const routesLayerRef = useRef<L.LayerGroup | null>(null);
  const markerByNameRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectRef = useRef(onSelectLocation);
  onSelectRef.current = onSelectLocation;

  const [tileStyle, setTileStyle] = useState<TileStyleKey>("osm");

  // Initialize Leaflet map once with ResizeObserver so tiles never collapse inside animated containers
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const firstValid = locations.find((l) => l.location.lat && l.location.lng);
    const center: [number, number] = firstValid
      ? [firstValid.location.lat, firstValid.location.lng]
      : [41.0082, 28.9784];

    const map = L.map(el, {
      center,
      zoom: 13,
      zoomControl: false,
      attributionControl: true,
    });

    routesLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(el);

    const timer = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 250);

    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      routesLayerRef.current = null;
      markerByNameRef.current.clear();
    };
  }, []);

  // Load & switch free tile provider with automatic fallback if a provider errors
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
      tileLayerRef.current = null;
    }

    const cfg = TILE_LAYERS[tileStyle];
    let errorCount = 0;

    const layer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      crossOrigin: true,
    });

    layer.on("tileerror", () => {
      errorCount += 1;
      // If multiple tiles fail on current provider, automatically switch to backup free provider
      if (errorCount === 4) {
        const currentIdx = TILE_ORDER.indexOf(tileStyle);
        const nextStyle = TILE_ORDER[(currentIdx + 1) % TILE_ORDER.length];
        if (nextStyle !== tileStyle) {
          setTileStyle(nextStyle);
        }
      }
    });

    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [tileStyle]);

  // Helper to build custom numbered marker icon
  const createMarkerIcon = (
    badgeLabel: string,
    hexColor: string,
    isSelected: boolean,
    isVisited: boolean
  ) => {
    const size = isSelected ? 34 : 26;
    const bgColor = isSelected ? "#0f172a" : isVisited ? "#059669" : hexColor;
    const ring = isSelected ? "0 0 0 4px rgba(15,23,42,0.22), 0 4px 12px rgba(15,23,42,0.3)" : "0 3px 10px rgba(15,23,42,0.25)";

    return L.divIcon({
      className: "custom-route-marker",
      html: `
        <div style="
          width: ${size}px;
          height: ${size}px;
          border-radius: 9999px;
          background: ${bgColor};
          color: #ffffff;
          border: 2.5px solid #ffffff;
          box-shadow: ${ring};
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: 'JetBrains Mono', monospace;
          font-size: ${badgeLabel.length > 2 ? "9px" : "11px"};
          font-weight: 700;
          cursor: pointer;
        ">${badgeLabel}</div>
      `,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
  };

  // Render markers and real street-following walking routes (via free OSRM proxy)
  useEffect(() => {
    const map = mapRef.current;
    const markersGroup = markersLayerRef.current;
    const routesGroup = routesLayerRef.current;
    if (!map || !markersGroup || !routesGroup) return;

    let cancelled = false;
    markersGroup.clearLayers();
    routesGroup.clearLayers();
    markerByNameRef.current.clear();

    const validLocs = locations.filter(
      (item) =>
        typeof item.location.lat === "number" &&
        typeof item.location.lng === "number" &&
        !isNaN(item.location.lat) &&
        !isNaN(item.location.lng) &&
        (item.location.lat !== 0 || item.location.lng !== 0)
    );

    if (validLocs.length === 0) {
      onRouteMetricsChange?.(null);
      return;
    }

    const bounds = L.latLngBounds([]);
    const dayPaths: Record<number, { color: string; coords: { lat: number; lng: number }[] }> = {};

    validLocs.forEach((item) => {
      const { location, dayNumber, color, index } = item;
      const coord: [number, number] = [location.lat, location.lng];
      bounds.extend(coord);

      const hex = DAY_COLORS[color] || "#2563eb";
      if (!dayPaths[dayNumber]) {
        dayPaths[dayNumber] = { color: hex, coords: [] };
      }
      dayPaths[dayNumber].coords.push({ lat: location.lat, lng: location.lng });

      const isSelected = activeLocation?.name === location.name;
      const isVisited = Boolean(location.isVisited);
      const badgeLabel =
        selectedDay === "saved" ? "♥" : selectedDay === "all" ? `${dayNumber}.${index}` : `${index}`;

      const marker = L.marker(coord, {
        icon: createMarkerIcon(badgeLabel, hex, isSelected, isVisited),
        zIndexOffset: isSelected ? 1000 : 10 + index,
      });

      const escapedName = location.name.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const escapedTime = (location.suggestedTime || "").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const escapedAddr = (location.address || "").replace(/</g, "&lt;").replace(/>/g, "&gt;");

      marker.bindPopup(
        `<div style="min-width:170px;max-width:230px;">
          <div style="font-weight:700;font-size:12px;color:#0f172a;">${escapedName}</div>
          <div style="font-size:11px;color:#475569;margin-top:2px;font-family:'JetBrains Mono',monospace;">${escapedTime}</div>
          ${escapedAddr ? `<div style="font-size:10px;color:#64748b;margin-top:4px;line-height:1.35;">${escapedAddr}</div>` : ""}
        </div>`,
        { closeButton: false, offset: [0, -10] }
      );

      marker.on("click", () => {
        onSelectRef.current(location);
      });

      marker.addTo(markersGroup);
      markerByNameRef.current.set(location.name, marker);
    });

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }

    // Draw initial preview lines and upgrade to real street-following walking routes via free OSRM
    if (selectedDay !== "saved") {
      const previewLines: Record<number, L.Polyline> = {};
      Object.entries(dayPaths).forEach(([dayNumStr, group]) => {
        if (group.coords.length > 1) {
          const preview = L.polyline(
            group.coords.map((c) => [c.lat, c.lng] as [number, number]),
            {
              color: group.color,
              weight: 3,
              opacity: 0.45,
              dashArray: "6 6",
              lineCap: "round",
            }
          ).addTo(routesGroup);
          previewLines[Number(dayNumStr)] = preview;
        }
      });

      const dayEntries = Object.entries(dayPaths).filter(([, g]) => g.coords.length > 1);
      if (dayEntries.length > 0) {
        Promise.all(
          dayEntries.map(async ([dayNumStr, group]) => {
            try {
              const res = await fetch("/api/route-geometry", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ coordinates: group.coords, profile: "foot" }),
              });
              if (!res.ok) return null;
              const data = await res.json();
              return { dayNum: Number(dayNumStr), color: group.color, data };
            } catch {
              return null;
            }
          })
        ).then((results) => {
          if (cancelled || !routesLayerRef.current) return;

          let totalDist = 0;
          let totalDur = 0;
          let anyStreetRouted = false;

          results.forEach((item) => {
            if (!item || !item.data?.path || item.data.path.length < 2) return;
            anyStreetRouted = true;
            totalDist += item.data.distanceMeters || 0;
            totalDur += item.data.durationSeconds || 0;

            const oldPreview = previewLines[item.dayNum];
            if (oldPreview) {
              routesLayerRef.current?.removeLayer(oldPreview);
            }

            // Crisp street-level walking route line
            L.polyline(item.data.path, {
              color: item.color,
              weight: 4,
              opacity: 0.85,
              lineJoin: "round",
              lineCap: "round",
            }).addTo(routesLayerRef.current!);
          });

          if (anyStreetRouted) {
            onRouteMetricsChange?.({
              distanceMeters: totalDist,
              durationSeconds: totalDur,
              isStreetRouted: true,
            });
          } else {
            onRouteMetricsChange?.(null);
          }
        });
      } else {
        onRouteMetricsChange?.(null);
      }
    } else {
      onRouteMetricsChange?.(null);
    }

    return () => {
      cancelled = true;
    };
  }, [locations, selectedDay]);

  // Highlight & pan smoothly when activeLocation changes without resetting map bounds or routes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    locations.forEach((item) => {
      const marker = markerByNameRef.current.get(item.location.name);
      if (!marker) return;
      const isSelected = activeLocation?.name === item.location.name;
      const isVisited = Boolean(item.location.isVisited);
      const hex = DAY_COLORS[item.color] || "#2563eb";
      const badgeLabel =
        selectedDay === "saved"
          ? "♥"
          : selectedDay === "all"
          ? `${item.dayNumber}.${item.index}`
          : `${item.index}`;
      marker.setIcon(createMarkerIcon(badgeLabel, hex, isSelected, isVisited));
      marker.setZIndexOffset(isSelected ? 1000 : 10 + item.index);
    });

    if (activeLocation && activeLocation.lat && activeLocation.lng) {
      map.panTo([activeLocation.lat, activeLocation.lng], { animate: true, duration: 0.35 });
    }
  }, [activeLocation, locations, selectedDay]);

  const handleFitBounds = () => {
    const map = mapRef.current;
    if (!map) return;
    const coords = locations
      .filter((l) => l.location.lat && l.location.lng)
      .map((l) => [l.location.lat, l.location.lng] as [number, number]);
    if (coords.length > 0) {
      map.fitBounds(L.latLngBounds(coords), { padding: [36, 36], maxZoom: 15 });
    }
  };

  const cycleTileStyle = () => {
    const idx = TILE_ORDER.indexOf(tileStyle);
    setTileStyle(TILE_ORDER[(idx + 1) % TILE_ORDER.length]);
  };

  return (
    <div className="relative w-full h-full min-h-[340px]">
      <div ref={containerRef} className="w-full h-full rounded-xl bg-slate-100" />

      {/* Free Map Style Switcher & Zoom Controls */}
      <div className="absolute top-3 right-3 flex flex-col gap-1.5 z-[400]">
        <button
          type="button"
          onClick={cycleTileStyle}
          className="px-2.5 py-1.5 bg-white/95 hover:bg-white text-slate-800 rounded-lg shadow-sm border border-slate-200 text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          title="Ücretsiz harita katmanını değiştir (OpenStreetMap / Modern / Uydu)"
        >
          <Layers className="w-3.5 h-3.5 text-slate-600" />
          <span>{TILE_LAYERS[tileStyle].label}</span>
        </button>
        <button
          type="button"
          onClick={() => mapRef.current?.zoomIn()}
          className="p-2 bg-white/95 hover:bg-white text-slate-700 rounded-lg shadow-sm border border-slate-200 flex items-center justify-center"
          title="Yakınlaştır"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => mapRef.current?.zoomOut()}
          className="p-2 bg-white/95 hover:bg-white text-slate-700 rounded-lg shadow-sm border border-slate-200 flex items-center justify-center"
          title="Uzaklaştır"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleFitBounds}
          className="p-2 bg-white/95 hover:bg-white text-slate-700 rounded-lg shadow-sm border border-slate-200 flex items-center justify-center"
          title="Tüm durakları sığdır"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
