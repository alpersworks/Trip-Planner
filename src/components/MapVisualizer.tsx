import React, { useState, useMemo, useEffect } from "react";
import { ItineraryData, LocationDetails } from "../types";
import {
  MapPin,
  BookOpen,
  Compass,
  Download,
  ChevronLeft,
  ChevronRight,
  Map as MapIcon,
  Globe,
} from "lucide-react";
import InteractiveMap, { RouteMetrics } from "./InteractiveMap";
import { STOP_CATEGORY_LABELS, calculateDistanceMeters, isValidCoord } from "../utils/timeUtils";

interface MapVisualizerProps {
  itinerary: ItineraryData;
  selectedDay: number | "all" | "saved";
  activeLocation: LocationDetails | null;
  onSelectLocation: (location: LocationDetails) => void;
  onOpenPlaceGuide?: (location: LocationDetails) => void;
  city?: string;
  country?: string;
  savedPlaces?: LocationDetails[];
  onOpenExportModal?: () => void;
}

export default function MapVisualizer({
  itinerary,
  selectedDay,
  activeLocation,
  onSelectLocation,
  onOpenPlaceGuide,
  savedPlaces = [],
  onOpenExportModal,
}: MapVisualizerProps) {
  const [mapMode, setMapMode] = useState<"street" | "vector">("street");
  const [streetMetrics, setStreetMetrics] = useState<RouteMetrics | null>(null);

  useEffect(() => {
    if (mapMode === "vector") {
      setStreetMetrics(null);
    }
  }, [mapMode, selectedDay]);

  const visibleLocationsWithDay = useMemo(() => {
    const list: { location: LocationDetails; dayNumber: number; color: string; index: number }[] = [];

    if (selectedDay === "saved") {
      savedPlaces.forEach((loc, idx) => {
        list.push({
          location: loc,
          dayNumber: 0,
          color: "rose",
          index: idx + 1,
        });
      });
      return list;
    }

    itinerary.days.forEach((day) => {
      if (selectedDay === "all" || day.dayNumber === selectedDay) {
        day.locations.forEach((loc, idx) => {
          if (!loc.isIgnored) {
            list.push({
              location: loc,
              dayNumber: day.dayNumber,
              color: day.color,
              index: idx + 1,
            });
          }
        });
      }
    });
    return list;
  }, [itinerary, selectedDay, savedPlaces]);

  const fallbackRouteKm = useMemo(() => {
    if (selectedDay === "saved" || visibleLocationsWithDay.length < 2) return null;
    let totalMeters = 0;
    for (let i = 1; i < visibleLocationsWithDay.length; i++) {
      const prev = visibleLocationsWithDay[i - 1];
      const curr = visibleLocationsWithDay[i];
      if (prev.dayNumber === curr.dayNumber) {
        totalMeters += calculateDistanceMeters(
          prev.location.lat,
          prev.location.lng,
          curr.location.lat,
          curr.location.lng
        );
      }
    }
    if (totalMeters <= 0) return null;
    return (totalMeters / 1000).toFixed(1);
  }, [visibleLocationsWithDay, selectedDay]);

  const activeIdx = useMemo(() => {
    if (!activeLocation) return -1;
    return visibleLocationsWithDay.findIndex((i) => i.location.name === activeLocation.name);
  }, [visibleLocationsWithDay, activeLocation]);

  const handleStep = (delta: number) => {
    if (visibleLocationsWithDay.length === 0) return;
    const base = activeIdx === -1 ? 0 : activeIdx;
    const nextIdx = (base + delta + visibleLocationsWithDay.length) % visibleLocationsWithDay.length;
    onSelectLocation(visibleLocationsWithDay[nextIdx].location);
  };

  const projectedPoints = useMemo(() => {
    const valid = visibleLocationsWithDay.filter((p) =>
      isValidCoord(p.location.lat, p.location.lng)
    );
    if (valid.length === 0) return [];
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    valid.forEach((p) => {
      if (p.location.lat < minLat) minLat = p.location.lat;
      if (p.location.lat > maxLat) maxLat = p.location.lat;
      if (p.location.lng < minLng) minLng = p.location.lng;
      if (p.location.lng > maxLng) maxLng = p.location.lng;
    });

    const latSpan = maxLat - minLat || 0.01;
    const lngSpan = maxLng - minLng || 0.01;

    return valid.map((p) => ({
      ...p,
      x: 14 + ((p.location.lng - minLng) / lngSpan) * 72,
      y: 86 - ((p.location.lat - minLat) / latSpan) * 72,
    }));
  }, [visibleLocationsWithDay]);

  const getStrokeColor = (color: string) => {
    const colors: Record<string, string> = {
      emerald: "#059669",
      amber: "#d97706",
      rose: "#e11d48",
      indigo: "#4f46e5",
      purple: "#7c3aed",
      cyan: "#0891b2",
      violet: "#6d28d9",
      blue: "#2563eb",
    };
    return colors[color] || "#2563eb";
  };

  const distanceSummary = useMemo(() => {
    if (streetMetrics && streetMetrics.distanceMeters > 0) {
      const km = (streetMetrics.distanceMeters / 1000).toFixed(1);
      const totalMins = Math.max(1, Math.round(streetMetrics.durationSeconds / 60));
      const durationLabel =
        totalMins >= 60
          ? `${Math.floor(totalMins / 60)}h ${totalMins % 60}m`
          : `${totalMins} min`;
      return `${km} km walking route · ~${durationLabel} walk`;
    }
    if (fallbackRouteKm) {
      return `~${fallbackRouteKm} km path`;
    }
    return "";
  }, [streetMetrics, fallbackRouteKm]);

  return (
    <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-950 font-display">Interactive Street Map</h3>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {visibleLocationsWithDay.length} {visibleLocationsWithDay.length === 1 ? "stop" : "stops"}
            {distanceSummary ? ` · ${distanceSummary}` : ""}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setMapMode("street")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-all whitespace-nowrap ${
                mapMode === "street"
                  ? "bg-white text-slate-950 shadow-xs"
                  : "text-slate-600 hover:text-slate-950"
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Map</span>
            </button>
            <button
              type="button"
              onClick={() => setMapMode("vector")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-all whitespace-nowrap ${
                mapMode === "vector"
                  ? "bg-white text-slate-950 shadow-xs"
                  : "text-slate-600 hover:text-slate-950"
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Schematic</span>
            </button>
          </div>

          {onOpenExportModal && (
            <button
              type="button"
              onClick={onOpenExportModal}
              className="p-2 text-slate-600 hover:text-slate-950 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors"
              title="Export route (Google Maps / KML / Text)"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="relative h-[340px] sm:h-[420px] bg-slate-100 rounded-xl overflow-hidden border border-slate-200/80">
        {mapMode === "street" ? (
          <InteractiveMap
            locations={visibleLocationsWithDay}
            activeLocation={activeLocation}
            onSelectLocation={onSelectLocation}
            selectedDay={selectedDay}
            onRouteMetricsChange={setStreetMetrics}
          />
        ) : (
          <div className="relative w-full h-full bg-slate-50">
            {projectedPoints.length === 0 ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 space-y-2">
                <Compass className="w-7 h-7 text-slate-300" />
                <p className="text-xs text-slate-400">No stops available to display on the map.</p>
              </div>
            ) : (
              <svg viewBox="0 0 100 100" className="w-full h-full">
                {selectedDay !== "saved" &&
                  itinerary.days.map((day) => {
                    if (selectedDay !== "all" && day.dayNumber !== selectedDay) return null;
                    const pts = projectedPoints.filter((p) => p.dayNumber === day.dayNumber);
                    if (pts.length < 2) return null;
                    const pathD = pts
                      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`)
                      .join(" ");
                    return (
                      <path
                        key={`path-${day.dayNumber}`}
                        d={pathD}
                        fill="none"
                        stroke={getStrokeColor(day.color)}
                        strokeWidth="0.9"
                        strokeDasharray="2 1.5"
                        strokeLinecap="round"
                      />
                    );
                  })}

                {projectedPoints.map((pt, idx) => {
                  const isSelected = activeLocation?.name === pt.location.name;
                  const stroke = getStrokeColor(pt.color);
                  return (
                    <g
                      key={`pt-${pt.location.name}-${idx}`}
                      transform={`translate(${pt.x}, ${pt.y})`}
                      className="cursor-pointer"
                      onClick={() => onSelectLocation(pt.location)}
                    >
                      <circle
                        r={isSelected ? 4.2 : 3}
                        fill={isSelected ? "#0f172a" : "#ffffff"}
                        stroke={isSelected ? "#0f172a" : stroke}
                        strokeWidth="0.8"
                      />
                      <text
                        textAnchor="middle"
                        dy=".35em"
                        fontSize="2.2"
                        fontWeight="700"
                        fill={isSelected ? "#ffffff" : "#0f172a"}
                      >
                        {selectedDay === "saved" ? "♥" : pt.index}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        )}
      </div>

      {activeLocation && (
        <div className="pt-3 border-t border-slate-100 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                {activeIdx !== -1 && (
                  <span className="font-bold text-slate-950">
                    Stop {activeIdx + 1}/{visibleLocationsWithDay.length}
                  </span>
                )}
                <span>·</span>
                <span>{activeLocation.suggestedTime}</span>
                {activeLocation.isNextDay && <span>· Next night</span>}
                <span>·</span>
                <span>{activeLocation.duration}</span>
                {activeLocation.category && STOP_CATEGORY_LABELS[activeLocation.category] && (
                  <>
                    <span>·</span>
                    <span className="font-sans">
                      {STOP_CATEGORY_LABELS[activeLocation.category]}
                    </span>
                  </>
                )}
              </div>
              <h4 className="text-sm font-bold text-slate-950 mt-1 truncate font-display">
                {activeLocation.name}
              </h4>
            </div>

            {visibleLocationsWithDay.length > 1 && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleStep(-1)}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 transition-colors"
                  title="Previous stop"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStep(1)}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 transition-colors"
                  title="Next stop"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
            {activeLocation.description}
          </p>

          {activeLocation.address && (
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{activeLocation.address}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onOpenPlaceGuide && (
              <button
                type="button"
                onClick={() => onOpenPlaceGuide(activeLocation)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Detailed Guide &amp; Sources</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
