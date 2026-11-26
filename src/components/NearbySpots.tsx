import React, { useState, useEffect, useRef } from "react";
import { LocationDetails, NearbyPlace, ExternalSource, StopCategory } from "../types";
import { postJson } from "../utils/apiClient";
import {
  Utensils,
  Coffee,
  Wine,
  Fuel,
  IceCream,
  Film,
  X,
  Loader2,
  Footprints,
  Search,
  Plus,
  Check,
  ExternalLink,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface NearbySpotsProps {
  location: LocationDetails;
  city?: string;
  country?: string;
  onClose: () => void;
  onAddPlaceToRoute?: (place: LocationDetails) => void;
}

const CATEGORIES: {
  id: string;
  label: string;
  stopCategory: StopCategory;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "cafe", label: "Café", stopCategory: "kafe", icon: Coffee },
  { id: "atistirmalik", label: "Treats", stopCategory: "atistirmalik", icon: IceCream },
  { id: "restoran", label: "Dining", stopCategory: "yemek", icon: Utensils },
  { id: "bar", label: "Bars", stopCategory: "gece", icon: Wine },
  { id: "sinema", label: "Cinema", stopCategory: "sinema", icon: Film },
  { id: "benzinlik", label: "Fuel", stopCategory: "gezi", icon: Fuel },
];

export default function NearbySpots({
  location,
  city,
  country,
  onClose,
  onAddPlaceToRoute,
}: NearbySpotsProps) {
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [spots, setSpots] = useState<NearbyPlace[]>([]);
  const [sources, setSources] = useState<ExternalSource[]>([]);
  const [addedNames, setAddedNames] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const handleCategorySelect = (categoryId: string) => {
    setActiveCategory(categoryId);
    setSearchQuery("");
    fetchNearbySpots(categoryId, "");
  };

  const fetchNearbySpots = async (categoryId: string, query: string) => {
    const reqId = ++requestIdRef.current;
    setIsLoading(true);
    setError(null);
    setSpots([]);
    setSources([]);

    try {
      const data = await postJson<{ places?: NearbyPlace[]; sources?: ExternalSource[] }>(
        "/api/nearby",
        {
          locationName: location.name,
          lat: location.lat,
          lng: location.lng,
          city,
          country,
          category: categoryId,
          query,
        },
        "Unable to fetch nearby places."
      );

      if (reqId !== requestIdRef.current) return;
      setSpots(data.places || []);
      setSources(data.sources || []);
    } catch (err: any) {
      if (reqId !== requestIdRef.current) return;
      setError(err.message || "Something went wrong.");
    } finally {
      if (reqId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCategory) return;
    fetchNearbySpots(activeCategory, searchQuery);
  };

  const handleAddSpot = (spot: NearbyPlace) => {
    if (!onAddPlaceToRoute) return;
    const catMeta = CATEGORIES.find((c) => c.id === activeCategory);
    const newLoc: LocationDetails = {
      name: spot.name,
      description: spot.description,
      anecdote: `Discovered near ${location.name}.`,
      duration: spot.estimatedDuration || "45 min",
      lat: spot.lat || location.lat,
      lng: spot.lng || location.lng,
      suggestedTime: location.suggestedTime,
      address: spot.address || `${spot.name}, ${city || ""}`,
      category: catMeta?.stopCategory || "kafe",
      transportFromPrev: spot.distance,
      extraPlaces: [],
      isNextDay: location.isNextDay,
    };
    onAddPlaceToRoute(newLoc);
    setAddedNames((prev) => new Set(prev).add(spot.name));
  };

  const getPlaceholder = (catId: string) => {
    switch (catId) {
      case "bar":
        return "e.g., cozy cocktail bar, live jazz, craft pub...";
      case "cafe":
        return "e.g., quiet coffee shop, specialty espresso, bakery...";
      case "atistirmalik":
        return "e.g., artisan gelato, local pastry, street food...";
      case "restoran":
        return "e.g., local bistro, seafood, quick lunch...";
      case "sinema":
        return "e.g., indie cinema, open-air theater, arts center...";
      case "benzinlik":
        return "e.g., 24/7 station, highway stop...";
      default:
        return "Filter by vibe, cuisine, or venue name...";
    }
  };

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/60 backdrop-blur-xs"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 12 }}
        transition={{ duration: 0.18 }}
        className="bg-white border border-slate-200 text-slate-900 rounded-2xl shadow-2xl relative w-full max-w-2xl max-h-[86vh] overflow-hidden flex flex-col z-50"
      >
        <div className="p-5 border-b border-slate-100 flex justify-between items-start gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-slate-500">Nearby Discovery</div>
            <h3 className="text-base font-bold text-slate-950 truncate mt-0.5 font-display">
              {location.name}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Explore real places within walking distance and add favorites directly to your route.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategorySelect(cat.id)}
                  className={`p-2.5 rounded-xl border flex flex-col items-center justify-center text-center transition-colors ${
                    isActive
                      ? "bg-slate-950 border-slate-950 text-white"
                      : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="w-4 h-4 mb-1" />
                  <span className="text-[11px] font-semibold whitespace-nowrap">{cat.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-5 pt-3.5">
          {activeCategory ? (
            <form onSubmit={handleSearchSubmit} className="relative flex items-center">
              <Search className="absolute left-3.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder={getPlaceholder(activeCategory)}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-20 h-10 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 text-xs text-slate-900"
              />
              <button
                type="submit"
                className="absolute right-1.5 px-3 py-1.5 bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors"
              >
                Search
              </button>
            </form>
          ) : (
            <div className="text-center py-2.5 bg-slate-50 border border-slate-200/70 rounded-xl text-xs text-slate-500">
              Select a category above to start exploring.
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 min-h-[220px]">
          <AnimatePresence mode="wait">
            {isLoading ? (
              <motion.div
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col items-center justify-center space-y-2 py-10"
              >
                <Loader2 className="w-7 h-7 text-slate-900 animate-spin" />
                <p className="text-xs text-slate-500 font-medium">Scanning nearby venues...</p>
              </motion.div>
            ) : error ? (
              <div className="text-center py-10 text-xs text-rose-600 font-medium">{error}</div>
            ) : spots.length > 0 ? (
              <div className="space-y-4">
                <div className="divide-y divide-slate-100">
                  {spots.map((spot, i) => {
                    const isAdded = addedNames.has(spot.name);
                    return (
                      <div
                        key={`${spot.name}-${i}`}
                        className="py-3.5 first:pt-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 flex-1 min-w-0">
                          <span className="text-xs font-mono font-bold text-slate-400 mt-0.5 tabular-nums">
                            {i + 1}.
                          </span>
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-xs font-bold text-slate-950">{spot.name}</h4>
                              <span className="text-[11px] font-mono text-slate-500 inline-flex items-center gap-1 tabular-nums">
                                <Footprints className="w-3 h-3" />
                                {spot.distance}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                              {spot.description}
                            </p>
                            {spot.address && (
                              <p className="text-[11px] text-slate-400 mt-1">{spot.address}</p>
                            )}
                          </div>
                        </div>

                        {onAddPlaceToRoute && (
                          <button
                            type="button"
                            disabled={isAdded}
                            onClick={() => handleAddSpot(spot)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap self-start transition-colors ${
                              isAdded
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-slate-950 hover:bg-slate-800 text-white"
                            }`}
                          >
                            {isAdded ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Added</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add to Route</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {sources.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-600">Sources:</span>
                    {sources.slice(0, 4).map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-950 underline underline-offset-2"
                      >
                        <span className="max-w-[160px] truncate">{src.title}</span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center py-12 text-xs text-slate-500">
                {activeCategory
                  ? "No nearby places matched this filter."
                  : "Pick a category to discover cafés, treats, dining, or cinemas nearby."}
              </div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}
