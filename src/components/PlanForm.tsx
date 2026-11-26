import React, { useState, useEffect, useRef } from "react";
import { PlanInputs, TravelPace, DayHourConfig } from "../types";
import {
  MapPin,
  Clock,
  Navigation,
  Hotel,
  Compass,
  ChevronDown,
  Check,
  Gauge,
  Moon,
  ArrowRight,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { DESTINATIONS } from "../data/destinations";
import {
  START_HOUR_OPTIONS,
  PACE_OPTIONS,
  getValidEndHourOptions,
  calculateActiveHours,
  calculateTargetLocationsForPace,
  calculateFlightWindowSchedule,
  FlightWindowSchedule,
  formatExtendedHour,
  isOvernightEndHour,
  parseExtendedMinutes,
} from "../utils/timeUtils";

interface PlanFormProps {
  onSubmit: (inputs: PlanInputs) => void;
  isLoading: boolean;
}

const PRESET_STYLES = [
  {
    id: "General Highlights",
    label: "General Highlights",
    desc: "Iconic landmarks and a well-balanced city overview",
  },
  {
    id: "Food & Drink",
    label: "Food & Drink",
    desc: "Local eateries, street food, markets, and specialty coffee",
  },
  {
    id: "Culture & Art",
    label: "Culture & Art",
    desc: "Museums, historic architecture, galleries, and heritage sites",
  },
  {
    id: "Romantic",
    label: "Romantic",
    desc: "Scenic terraces, quiet avenues, and atmospheric evening walks",
  },
  {
    id: "Nature & Parks",
    label: "Nature & Parks",
    desc: "Gardens, waterfront strolls, and lush urban green spaces",
  },
  {
    id: "City Life",
    label: "City & Nightlife",
    desc: "Lively squares, local neighborhoods, boutiques, and bars",
  },
  {
    id: "Hidden Gems",
    label: "Hidden Gems",
    desc: "Off-the-beaten-path corners and authentic local favorites",
  },
];

const QUICK_HOUR_PRESETS = [
  { label: "Standard (09:00 – 22:00)", start: "09:00", end: "22:00" },
  { label: "Long Day (09:30 – 00:00)", start: "09:30", end: "24:00" },
  { label: "Night Owl (10:30 – 03:00)", start: "10:30", end: "27:00" },
  { label: "All Day & Night (09:00 – 04:00)", start: "09:00", end: "28:00" },
];

export default function PlanForm({ onSubmit, isLoading }: PlanFormProps) {
  const [inputs, setInputs] = useState<PlanInputs>({
    country: "",
    cities: "",
    arrivalDate: "",
    arrivalTime: "12:00",
    departureDate: "",
    departureTime: "18:00",
    accommodation: "",
    planType: "flights",
    daysCount: 3,
    travelStyle: "General Highlights",
    pace: "orta",
  });

  const [selectedStyles, setSelectedStyles] = useState<string[]>(["General Highlights"]);
  const [districts, setDistricts] = useState("");
  const [pace, setPace] = useState<TravelPace>("orta");
  const [globalStartHour, setGlobalStartHour] = useState("09:00");
  const [globalEndHour, setGlobalEndHour] = useState("23:00");
  const [customizeDayHours, setCustomizeDayHours] = useState(false);
  const [dayHours, setDayHours] = useState<DayHourConfig[]>([]);

  const [customStyle, setCustomStyle] = useState("");
  const [isCustomStyleActive, setIsCustomStyleActive] = useState(false);

  const [isCountryOpen, setIsCountryOpen] = useState(false);
  const [isCityOpen, setIsCityOpen] = useState(false);
  const [isDistrictOpen, setIsDistrictOpen] = useState(false);

  const countryRef = useRef<HTMLDivElement>(null);
  const cityRef = useRef<HTMLDivElement>(null);
  const districtRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (countryRef.current && !countryRef.current.contains(event.target as Node)) {
        setIsCountryOpen(false);
      }
      if (cityRef.current && !cityRef.current.contains(event.target as Node)) {
        setIsCityOpen(false);
      }
      if (districtRef.current && !districtRef.current.contains(event.target as Node)) {
        setIsDistrictOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const [calcSummary, setCalcSummary] = useState<FlightWindowSchedule | null>(null);
  const [formValidationError, setFormValidationError] = useState<string | null>(null);
  const [liveCities, setLiveCities] = useState<string[]>([]);
  const [isSearchingCities, setIsSearchingCities] = useState(false);
  const [liveDistricts, setLiveDistricts] = useState<string[]>([]);
  const [isSearchingDistricts, setIsSearchingDistricts] = useState(false);
  const userToggledCustomHoursRef = useRef(false);

  // Destination lookup helpers
  const trimmedCountry = inputs.country.trim().toLowerCase();
  const matchedCountryKey = trimmedCountry
    ? Object.keys(DESTINATIONS).find((c) => c.toLowerCase() === trimmedCountry) ||
      Object.keys(DESTINATIONS).find((c) => c.toLowerCase().includes(trimmedCountry)) ||
      null
    : null;

  const countriesList = Object.keys(DESTINATIONS);
  const filteredCountries = countriesList.filter((c) =>
    c.toLowerCase().includes(trimmedCountry)
  );
  const visibleCountries = filteredCountries.slice(0, 60);

  const countryCities = matchedCountryKey ? DESTINATIONS[matchedCountryKey] : [];

  const activeCities = inputs.cities
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);

  const activeDistricts = districts
    .split(",")
    .map((d) => d.trim())
    .filter(Boolean);

  const getLastSegment = (val: string) => {
    if (!val) return "";
    const segments = val.split(",");
    return segments[segments.length - 1].trim().toLowerCase();
  };

  const lastCitySegment = getLastSegment(inputs.cities);
  const localFilteredCities = countryCities.filter((city) =>
    city.name.toLowerCase().includes(lastCitySegment)
  );
  const mergedCityOptions: string[] = [
    ...localFilteredCities.map((c) => c.name),
    ...liveCities.filter(
      (lc) => !localFilteredCities.some((c) => c.name.toLowerCase() === lc.toLowerCase())
    ),
  ].slice(0, 60);

  const availableDistricts: string[] = [];
  if (matchedCountryKey) {
    activeCities.forEach((cityName) => {
      const cityObj = DESTINATIONS[matchedCountryKey].find(
        (c) => c.name.toLowerCase() === cityName.toLowerCase()
      );
      if (cityObj) {
        cityObj.districts.forEach((d) => {
          if (!availableDistricts.includes(d)) {
            availableDistricts.push(d);
          }
        });
      }
    });
  }

  const lastDistrictSegment = getLastSegment(districts);
  const localFilteredDistricts = availableDistricts.filter((dist) =>
    dist.toLowerCase().includes(lastDistrictSegment)
  );
  const mergedDistrictOptions: string[] = [
    ...localFilteredDistricts,
    ...liveDistricts.filter(
      (ld) => !localFilteredDistricts.some((d) => d.toLowerCase() === ld.toLowerCase())
    ),
  ].slice(0, 60);

  // Live OpenStreetMap/Photon autocomplete for any city or town worldwide when typing
  useEffect(() => {
    const query = lastCitySegment.trim();
    const countryName = matchedCountryKey || inputs.country.trim();
    if (!isCityOpen || !countryName || query.length < 2) {
      setLiveCities([]);
      setIsSearchingCities(false);
      return;
    }
    const alreadyExact = countryCities.some((c) => c.name.toLowerCase() === query);
    if (alreadyExact) {
      setLiveCities([]);
      setIsSearchingCities(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearchingCities(true);
      try {
        const qs = new URLSearchParams({
          type: "city",
          q: query,
          country: countryName,
        });
        const res = await fetch(`/api/locations/search?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data?.results)) {
          setLiveCities(data.results);
        }
      } catch {
        // Ignore abort / network errors (offline fallback still works)
      } finally {
        setIsSearchingCities(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isCityOpen, lastCitySegment, matchedCountryKey, inputs.country]);

  // Live OpenStreetMap/Photon autocomplete for neighborhoods & districts in the chosen city
  const primaryCityForDistrictSearch = activeCities[activeCities.length - 1] || "";
  useEffect(() => {
    const query = lastDistrictSegment.trim();
    const countryName = matchedCountryKey || inputs.country.trim();
    if (!isDistrictOpen || !primaryCityForDistrictSearch || query.length < 2) {
      setLiveDistricts([]);
      setIsSearchingDistricts(false);
      return;
    }
    const alreadyExact = availableDistricts.some((d) => d.toLowerCase() === query);
    if (alreadyExact) {
      setLiveDistricts([]);
      setIsSearchingDistricts(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearchingDistricts(true);
      try {
        const qs = new URLSearchParams({
          type: "district",
          q: query,
          city: primaryCityForDistrictSearch,
          country: countryName,
        });
        const res = await fetch(`/api/locations/search?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data?.results)) {
          setLiveDistricts(data.results);
        }
      } catch {
        // Ignore abort / network errors
      } finally {
        setIsSearchingDistricts(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isDistrictOpen, lastDistrictSegment, primaryCityForDistrictSearch, matchedCountryKey, inputs.country]);

  const selectCountry = (countryName: string) => {
    setInputs((prev) => ({
      ...prev,
      country: countryName,
      cities: "",
    }));
    setDistricts("");
    setLiveCities([]);
    setLiveDistricts([]);
    setIsCountryOpen(false);
  };

  const toggleCity = (cityName: string) => {
    const rawSegments = inputs.cities
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);

    const existingIdx = rawSegments.findIndex(
      (c) => c.toLowerCase() === cityName.toLowerCase()
    );

    let updatedCities: string[];
    if (existingIdx !== -1) {
      updatedCities = rawSegments.filter((_, idx) => idx !== existingIdx);
    } else {
      // If user typed a partial filter as the last segment (e.g. "Rome, Fl"), replace that partial segment
      const lastSeg = rawSegments[rawSegments.length - 1];
      const lastIsPartialSearch =
        lastSeg &&
        cityName.toLowerCase().includes(lastSeg.toLowerCase()) &&
        lastSeg.toLowerCase() !== cityName.toLowerCase() &&
        !countryCities.some((c) => c.name.toLowerCase() === lastSeg.toLowerCase());

      updatedCities = lastIsPartialSearch
        ? [...rawSegments.slice(0, -1), cityName]
        : [...rawSegments, cityName];
    }

    setInputs((prev) => ({
      ...prev,
      cities: updatedCities.join(", "),
    }));

    if (matchedCountryKey && updatedCities.length === 0) {
      setDistricts("");
    }
  };

  const toggleDistrict = (districtName: string) => {
    const rawSegments = districts
      .split(",")
      .map((d) => d.trim())
      .filter(Boolean);

    const existingIdx = rawSegments.findIndex(
      (d) => d.toLowerCase() === districtName.toLowerCase()
    );

    let updatedDistricts: string[];
    if (existingIdx !== -1) {
      updatedDistricts = rawSegments.filter((_, idx) => idx !== existingIdx);
    } else {
      const lastSeg = rawSegments[rawSegments.length - 1];
      const lastIsPartialSearch =
        lastSeg &&
        districtName.toLowerCase().includes(lastSeg.toLowerCase()) &&
        lastSeg.toLowerCase() !== districtName.toLowerCase() &&
        !availableDistricts.some((d) => d.toLowerCase() === lastSeg.toLowerCase());

      updatedDistricts = lastIsPartialSearch
        ? [...rawSegments.slice(0, -1), districtName]
        : [...rawSegments, districtName];
    }

    setDistricts(updatedDistricts.join(", "));
  };

  // Set default dates in user's local timezone (avoids UTC yesterday shift after midnight)
  useEffect(() => {
    const formatLocalIsoDate = (d: Date) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    };
    const today = new Date();
    const formattedToday = formatLocalIsoDate(today);
    const threeDaysLater = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 3);
    const formattedFuture = formatLocalIsoDate(threeDaysLater);

    setInputs((prev) => ({
      ...prev,
      arrivalDate: formattedToday,
      departureDate: formattedFuture,
    }));
  }, []);

  // Calculate dynamic flight transit details
  const hasInvalidDateRange = Boolean(
    inputs.arrivalDate &&
      inputs.departureDate &&
      inputs.arrivalTime &&
      inputs.departureTime &&
      !calcSummary
  );

  useEffect(() => {
    if (inputs.arrivalDate && inputs.departureDate && inputs.arrivalTime && inputs.departureTime) {
      const schedule = calculateFlightWindowSchedule({
        arrivalDate: inputs.arrivalDate,
        arrivalTime: inputs.arrivalTime,
        departureDate: inputs.departureDate,
        departureTime: inputs.departureTime,
        globalStartHour,
        globalEndHour,
      });

      if (schedule) {
        setCalcSummary(schedule);
        setFormValidationError(null);
      } else {
        setCalcSummary(null);
      }
    } else {
      setCalcSummary(null);
    }
  }, [
    inputs.arrivalDate,
    inputs.arrivalTime,
    inputs.departureDate,
    inputs.departureTime,
    globalStartHour,
    globalEndHour,
  ]);

  // Safe handler when start hour changes: ensure endHour stays strictly after startHour + 2h
  const handleGlobalStartChange = (newStart: string) => {
    setGlobalStartHour(newStart);
    const validEnds = getValidEndHourOptions(newStart);
    let nextEnd = globalEndHour;
    if (parseExtendedMinutes(globalEndHour) < parseExtendedMinutes(newStart) + 120) {
      nextEnd = validEnds[Math.min(4, validEnds.length - 1)]?.value || "24:00";
      setGlobalEndHour(nextEnd);
    }
    setDayHours((prev) =>
      prev.map((item) => {
        const itemEnd =
          parseExtendedMinutes(item.endHour) < parseExtendedMinutes(newStart) + 120
            ? nextEnd
            : item.endHour;
        return {
          ...item,
          startHour: newStart,
          endHour: itemEnd,
          targetLocationsCount: calculateTargetLocationsForPace(newStart, itemEnd, pace),
        };
      })
    );
  };

  const handleGlobalEndChange = (newEnd: string) => {
    setGlobalEndHour(newEnd);
    setDayHours((prev) =>
      prev.map((item) => {
        const safeEnd =
          parseExtendedMinutes(newEnd) < parseExtendedMinutes(item.startHour) + 120
            ? item.endHour
            : newEnd;
        return {
          ...item,
          endHour: safeEnd,
          targetLocationsCount: calculateTargetLocationsForPace(item.startHour, safeEnd, pace),
        };
      })
    );
  };

  const applyQuickHourPreset = (start: string, end: string) => {
    setGlobalStartHour(start);
    setGlobalEndHour(end);
    setDayHours((prev) =>
      prev.map((item) => ({
        ...item,
        startHour: start,
        endHour: end,
        targetLocationsCount: calculateTargetLocationsForPace(start, end, pace),
      }))
    );
  };

  // Auto-open per-day location & hours customization when multiple cities or districts are selected
  const hasMultipleLocations = activeCities.length > 1 || activeDistricts.length > 1;
  useEffect(() => {
    if (hasMultipleLocations && !userToggledCustomHoursRef.current) {
      setCustomizeDayHours(true);
    }
  }, [hasMultipleLocations]);

  // Keep dayHours synced with dayCount (clamped to backend 1..14 limit), flight windows, locations, and pace
  const actualDaysCount =
    inputs.planType === "days"
      ? Math.max(1, Math.min(14, inputs.daysCount))
      : Math.max(1, Math.min(14, calcSummary?.daysDiff || 3));
  const activeCitiesKey = activeCities.join("|");
  const activeDistrictsKey = activeDistricts.join("|");

  useEffect(() => {
    setDayHours((prev) => {
      const citiesArr = activeCitiesKey ? activeCitiesKey.split("|") : [];
      const districtsArr = activeDistrictsKey ? activeDistrictsKey.split("|") : [];
      const flightWindows = inputs.planType === "flights" ? calcSummary?.dayWindows || [] : [];

      return Array.from({ length: actualDaysCount }).map((_, idx) => {
        const dayNumber = idx + 1;
        const existing = prev[idx];
        const fw = flightWindows.find((w) => w.dayNumber === dayNumber);
        const defaultStart = fw?.startHour || globalStartHour;
        const defaultEnd = fw?.endHour || globalEndHour;

        const startHour = customizeDayHours && existing ? existing.startHour : defaultStart;
        const endHour = customizeDayHours && existing ? existing.endHour : defaultEnd;

        // Auto-distribute multiple cities across days while preserving user's manual selection if still valid
        let assignedCity = existing?.city;
        if (citiesArr.length > 1) {
          if (!assignedCity || !citiesArr.includes(assignedCity)) {
            assignedCity = citiesArr[Math.floor((idx * citiesArr.length) / actualDaysCount)];
          }
        } else {
          assignedCity = citiesArr[0] || undefined;
        }

        // Preserve valid district assignment or auto-distribute when multiple districts in a single city
        let assignedDistrict = existing?.district;
        if (districtsArr.length > 0) {
          if (assignedDistrict && !districtsArr.includes(assignedDistrict)) {
            assignedDistrict = undefined;
          }
          if (!assignedDistrict && citiesArr.length <= 1 && districtsArr.length > 1) {
            assignedDistrict = districtsArr[Math.floor((idx * districtsArr.length) / actualDaysCount)];
          }
        } else {
          assignedDistrict = undefined;
        }

        return {
          dayNumber,
          startHour,
          endHour,
          city: assignedCity,
          district: assignedDistrict,
          targetLocationsCount: calculateTargetLocationsForPace(startHour, endHour, pace),
        };
      });
    });
  }, [
    actualDaysCount,
    globalStartHour,
    globalEndHour,
    customizeDayHours,
    pace,
    activeCitiesKey,
    activeDistrictsKey,
    inputs.planType,
    calcSummary,
  ]);

  const handleStyleClick = (styleId: string) => {
    setSelectedStyles((prev) => {
      if (prev.includes(styleId)) {
        const filtered = prev.filter((id) => id !== styleId);
        return filtered.length === 0 ? ["General Highlights"] : filtered;
      }
      if (prev.length === 1 && prev[0] === "General Highlights" && styleId !== "General Highlights") {
        return [styleId];
      }
      if (styleId === "General Highlights") {
        return ["General Highlights"];
      }
      return [...prev.filter((id) => id !== "General Highlights"), styleId];
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCountry = inputs.country.trim();
    const cleanCities = inputs.cities.trim();
    if (!cleanCountry || !cleanCities) {
      setFormValidationError("Please enter both a destination country and at least one city.");
      return;
    }
    if (hasInvalidDateRange) {
      setFormValidationError("Departure date and time must be after your arrival date and time.");
      return;
    }
    const cleanCustomStyle = customStyle.trim();
    if (isCustomStyleActive && !cleanCustomStyle) {
      setFormValidationError("Please enter your custom trip theme or switch back to presets.");
      return;
    }
    setFormValidationError(null);

    const finalStyles = isCustomStyleActive ? [cleanCustomStyle] : selectedStyles;
    const styleDescription = isCustomStyleActive
      ? cleanCustomStyle
      : finalStyles.map((style, idx) => `${idx + 1}. ${style}`).join(", ");

    onSubmit({
      ...inputs,
      country: cleanCountry,
      cities: cleanCities,
      accommodation: inputs.accommodation.trim(),
      travelStyle: styleDescription || "General Highlights",
      travelStyles: finalStyles,
      pace,
      districts: districts.trim() || undefined,
      globalStartHour,
      globalEndHour,
      customizeDayHours,
      dayHours: customizeDayHours ? dayHours : undefined,
    });
  };

  const validGlobalEndOptions = getValidEndHourOptions(globalStartHour);
  const globalActiveHours = calculateActiveHours(globalStartHour, globalEndHour);
  const globalTargetStops = calculateTargetLocationsForPace(globalStartHour, globalEndHour, pace);
  const isGlobalOvernight = isOvernightEndHour(globalEndHour);

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-8 max-w-4xl mx-auto bg-white p-6 md:p-10 rounded-2xl border border-slate-200/80 shadow-xs"
    >
      {/* Editorial Header */}
      <div className="space-y-2.5 pb-6 border-b border-slate-100">
        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
          Personal Itinerary &amp; Daily Route Studio
        </p>
        <h1 className="font-display text-2xl sm:text-3xl md:text-[34px] font-bold tracking-tight text-slate-950 text-balance leading-tight">
          Plan your trip around your exact pace and hours
        </h1>
        <p className="text-slate-500 text-sm sm:text-[15px] max-w-2xl leading-relaxed">
          Combine flight windows, late-night schedules, walking pace, and live local events into a
          single interactive map and editable day-by-day timeline.
        </p>
      </div>

      {/* Section 1: Destination & Accommodation */}
      <div className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Country */}
          <div ref={countryRef} className="space-y-1.5 relative">
            <label className="block text-xs font-semibold text-slate-700">Destination Country</label>
            <div className="relative">
              <MapPin className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                required
                placeholder="e.g., Italy, Japan, United Kingdom"
                className="w-full pl-10 pr-10 h-11 bg-slate-50/90 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-950 focus:bg-white transition-all text-sm font-medium text-slate-950 placeholder:text-slate-400"
                value={inputs.country}
                onChange={(e) => {
                  setInputs({ ...inputs, country: e.target.value });
                  setIsCountryOpen(true);
                }}
                onFocus={() => setIsCountryOpen(true)}
              />
              <button
                type="button"
                onClick={() => setIsCountryOpen(!isCountryOpen)}
                className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
                aria-label="Toggle country list"
              >
                <ChevronDown
                  className={`w-5 h-5 transition-transform duration-150 ${isCountryOpen ? "rotate-180" : ""}`}
                />
              </button>
            </div>

            <AnimatePresence>
              {isCountryOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.14 }}
                  className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg max-h-60 overflow-y-auto z-30 divide-y divide-slate-100"
                >
                  {visibleCountries.length > 0 ? (
                    <>
                      {filteredCountries.length > 60 && (
                        <div className="px-4 py-1.5 text-[11px] text-slate-400 bg-slate-50">
                          Showing 60 of {filteredCountries.length} countries — type to filter
                        </div>
                      )}
                      {visibleCountries.map((cName) => {
                        const isSelected = inputs.country.trim().toLowerCase() === cName.toLowerCase();
                        return (
                          <button
                            key={cName}
                            type="button"
                            onClick={() => selectCountry(cName)}
                            className="w-full px-4 py-2.5 text-left text-xs font-medium hover:bg-slate-50 flex items-center justify-between text-slate-700"
                          >
                            <span>{cName}</span>
                            {isSelected && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                          </button>
                        );
                      })}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsCountryOpen(false)}
                      className="w-full px-4 py-3 text-left text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Use &ldquo;{inputs.country}&rdquo; as a custom destination
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Cities */}
          <div ref={cityRef} className="space-y-1.5 relative">
            <label className="block text-xs font-semibold text-slate-700">Cities to Visit</label>
            <div className="relative">
              <Navigation className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                required
                placeholder={
                  matchedCountryKey
                    ? `e.g., ${countryCities.slice(0, 3).map((c) => c.name).join(", ")}`
                    : "e.g., Rome, Florence"
                }
                className="w-full pl-10 pr-10 h-11 bg-slate-50/90 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-950 focus:bg-white transition-all text-sm font-medium text-slate-950 placeholder:text-slate-400"
                value={inputs.cities}
                onChange={(e) => {
                  setInputs({ ...inputs, cities: e.target.value });
                  setIsCityOpen(true);
                }}
                onFocus={() => setIsCityOpen(true)}
              />
              <button
                type="button"
                onClick={() => setIsCityOpen(!isCityOpen)}
                className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
                aria-label="Toggle city list"
              >
                <ChevronDown
                  className={`w-5 h-5 transition-transform duration-150 ${isCityOpen ? "rotate-180" : ""}`}
                />
              </button>
            </div>

            <AnimatePresence>
              {isCityOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.14 }}
                  className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg max-h-60 overflow-y-auto z-30"
                >
                  {!matchedCountryKey && !inputs.country.trim() ? (
                    <div className="px-4 py-3 text-xs text-slate-500">
                      Select a country first, or type any city name directly.
                    </div>
                  ) : mergedCityOptions.length > 0 || isSearchingCities ? (
                    <div className="p-1.5 space-y-0.5">
                      <div className="px-2.5 py-1 text-[11px] font-medium text-slate-400 flex items-center justify-between gap-2">
                        <span>
                          Cities in {matchedCountryKey || inputs.country.trim()} (multi-select)
                        </span>
                        {isSearchingCities && (
                          <span className="text-[10px] text-slate-400">Searching worldwide...</span>
                        )}
                      </div>
                      {mergedCityOptions.map((cityName) => {
                        const isSelected = activeCities.some(
                          (ac) => ac.toLowerCase() === cityName.toLowerCase()
                        );
                        return (
                          <button
                            key={cityName}
                            type="button"
                            onClick={() => toggleCity(cityName)}
                            className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium hover:bg-slate-50 flex items-center gap-2 text-slate-700"
                          >
                            <span
                              className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? "border-slate-950 bg-slate-950 text-white"
                                  : "border-slate-300 bg-white"
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span>{cityName}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsCityOpen(false)}
                      className="w-full px-4 py-3 text-left text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Use &ldquo;{lastCitySegment || inputs.cities}&rdquo; as a custom city
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* District & Accommodation */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div ref={districtRef} className="space-y-1.5 relative">
            <label className="block text-xs font-semibold text-slate-700">
              Districts / Neighborhoods{" "}
              <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <div className="relative">
              <Compass className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder={
                  activeCities.length > 0 && availableDistricts.length > 0
                    ? `e.g., ${availableDistricts.slice(0, 3).join(", ")}`
                    : "e.g., Trastevere, Shibuya, Soho"
                }
                className="w-full pl-10 pr-10 h-11 bg-slate-50/90 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-950 focus:bg-white transition-all text-sm text-slate-950 font-medium placeholder:text-slate-400"
                value={districts}
                onChange={(e) => {
                  setDistricts(e.target.value);
                  setIsDistrictOpen(true);
                }}
                onFocus={() => setIsDistrictOpen(true)}
              />
              <button
                type="button"
                onClick={() => setIsDistrictOpen(!isDistrictOpen)}
                className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
                aria-label="Toggle district list"
              >
                <ChevronDown
                  className={`w-5 h-5 transition-transform duration-150 ${isDistrictOpen ? "rotate-180" : ""}`}
                />
              </button>
            </div>

            <AnimatePresence>
              {isDistrictOpen && (mergedDistrictOptions.length > 0 || isSearchingDistricts) && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.14 }}
                  className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg max-h-60 overflow-y-auto z-30 p-1.5 space-y-0.5"
                >
                  {isSearchingDistricts && (
                    <div className="px-2.5 py-1 text-[11px] text-slate-400">
                      Searching neighborhoods...
                    </div>
                  )}
                  {mergedDistrictOptions.map((distName) => {
                    const isSelected = activeDistricts.some(
                      (d) => d.toLowerCase() === distName.toLowerCase()
                    );
                    return (
                      <button
                        key={distName}
                        type="button"
                        onClick={() => toggleDistrict(distName)}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium hover:bg-slate-50 flex items-center gap-2 text-slate-700"
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            isSelected
                              ? "border-slate-950 bg-slate-950 text-white"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                        <span>{distName}</span>
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
            <p className="text-[11px] text-slate-400">
              Narrowing neighborhoods keeps stops tightly clustered around those areas.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Hotel / Stay Address{" "}
              <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <div className="relative">
              <Hotel className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="e.g., Hotel Artemide, Via Nazionale"
                className="w-full pl-10 pr-4 h-11 bg-slate-50/90 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-950 focus:bg-white transition-all text-sm text-slate-950 placeholder:text-slate-400"
                value={inputs.accommodation}
                onChange={(e) => setInputs({ ...inputs, accommodation: e.target.value })}
              />
            </div>
            <p className="text-[11px] text-slate-400">
              Each day begins near your accommodation for an effortless morning start.
            </p>
          </div>
        </div>
      </div>

      {/* Section 2: Flight Dates & Scope */}
      <div className="pt-6 border-t border-slate-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-950 font-display">
            <Clock className="w-4 h-4 text-slate-500" />
            <span>Travel Dates &amp; Flight Times</span>
          </div>
          {calcSummary ? (
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {calcSummary.totalHours}h total · ~{calcSummary.availableHours}h net exploration ·{" "}
              {calcSummary.daysDiff} {calcSummary.daysDiff === 1 ? "day" : "days"}
            </div>
          ) : hasInvalidDateRange ? (
            <div className="text-xs font-medium text-rose-600">
              Departure must be after arrival
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2 p-4 bg-slate-50/80 border border-slate-200/80 rounded-xl">
            <div className="text-xs font-semibold text-slate-700">Arrival Date &amp; Landing Time</div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="date"
                required
                className="px-3 h-10 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-950 font-mono"
                value={inputs.arrivalDate}
                onChange={(e) => {
                  const newArrival = e.target.value;
                  setInputs((prev) => {
                    let nextDeparture = prev.departureDate;
                    if (newArrival && (!prev.departureDate || prev.departureDate < newArrival)) {
                      const d = new Date(`${newArrival}T12:00:00`);
                      if (!isNaN(d.getTime())) {
                        d.setDate(d.getDate() + 3);
                        nextDeparture = d.toISOString().split("T")[0];
                      }
                    }
                    return { ...prev, arrivalDate: newArrival, departureDate: nextDeparture };
                  });
                }}
              />
              <input
                type="time"
                required
                className="px-3 h-10 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-950 font-mono"
                value={inputs.arrivalTime}
                onChange={(e) => setInputs({ ...inputs, arrivalTime: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-2 p-4 bg-slate-50/80 border border-slate-200/80 rounded-xl">
            <div className="text-xs font-semibold text-slate-700">
              Departure Date &amp; Flight Time
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="date"
                required
                min={inputs.arrivalDate || undefined}
                className="px-3 h-10 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-950 font-mono"
                value={inputs.departureDate}
                onChange={(e) => setInputs({ ...inputs, departureDate: e.target.value })}
              />
              <input
                type="time"
                required
                className="px-3 h-10 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-950 font-mono"
                value={inputs.departureTime}
                onChange={(e) => setInputs({ ...inputs, departureTime: e.target.value })}
              />
            </div>
          </div>
        </div>

        {/* Scope selector */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl self-start">
            <button
              type="button"
              onClick={() => setInputs({ ...inputs, planType: "flights" })}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                inputs.planType === "flights"
                  ? "bg-white text-slate-950 shadow-xs"
                  : "text-slate-600 hover:text-slate-950"
              }`}
            >
              Match Flight Window
            </button>
            <button
              type="button"
              onClick={() => setInputs({ ...inputs, planType: "days" })}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                inputs.planType === "days"
                  ? "bg-white text-slate-950 shadow-xs"
                  : "text-slate-600 hover:text-slate-950"
              }`}
            >
              Custom Day Count
            </button>
          </div>

          {inputs.planType === "days" && (
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-slate-600">Days to plan:</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 font-bold hover:bg-slate-50"
                  onClick={() =>
                    setInputs((prev) => ({ ...prev, daysCount: Math.max(1, prev.daysCount - 1) }))
                  }
                >
                  -
                </button>
                <span className="w-8 text-center text-sm font-bold font-mono text-slate-950 tabular-nums">
                  {inputs.daysCount}
                </span>
                <button
                  type="button"
                  className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 font-bold hover:bg-slate-50"
                  onClick={() =>
                    setInputs((prev) => ({ ...prev, daysCount: Math.min(14, prev.daysCount + 1) }))
                  }
                >
                  +
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Section 3: Travel Pace */}
      <div className="pt-6 border-t border-slate-100 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-950 font-display">
            <Gauge className="w-4 h-4 text-slate-500" />
            <span>Travel Pace</span>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            ~{globalTargetStops} stops / day with current hours
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {PACE_OPTIONS.map((opt) => {
            const isActive = pace === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPace(opt.id)}
                className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between ${
                  isActive
                    ? "border-slate-950 bg-slate-950 text-white shadow-xs"
                    : "border-slate-200 bg-white hover:border-slate-300 text-slate-800"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">{opt.label}</span>
                    <span
                      className={`text-[11px] font-mono ${
                        isActive ? "text-slate-300" : "text-slate-400"
                      }`}
                    >
                      {opt.shortLabel}
                    </span>
                  </div>
                  <p
                    className={`text-[11px] mt-1.5 leading-snug ${
                      isActive ? "text-slate-200" : "text-slate-500"
                    }`}
                  >
                    {opt.desc}
                  </p>
                </div>
                <p
                  className={`text-[10px] mt-2.5 pt-2 border-t leading-snug ${
                    isActive
                      ? "border-slate-800 text-slate-300"
                      : "border-slate-100 text-slate-400"
                  }`}
                >
                  {opt.detail}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 4: Daily Active Hours with Overnight Support */}
      <div className="pt-6 border-t border-slate-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-950 font-display">
            <Moon className="w-4 h-4 text-slate-500" />
            <span>Daily Start &amp; Late-Night End Hours</span>
          </div>
          <span className="text-xs font-mono text-slate-600 tabular-nums">
            {globalStartHour} → {formatExtendedHour(globalEndHour)} · {globalActiveHours}h
          </span>
        </div>

        {/* Quick presets */}
        <div className="flex flex-wrap gap-2">
          {QUICK_HOUR_PRESETS.map((preset) => {
            const isMatch = globalStartHour === preset.start && globalEndHour === preset.end;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyQuickHourPreset(preset.start, preset.end)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  isMatch
                    ? "bg-slate-950 border-slate-950 text-white"
                    : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">Morning Start Time</label>
            <select
              value={globalStartHour}
              onChange={(e) => handleGlobalStartChange(e.target.value)}
              className="w-full px-3 h-11 border border-slate-200 rounded-xl text-sm bg-slate-50/90 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-950 text-slate-950 font-mono"
            >
              {START_HOUR_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              End of Day (Up to 05:00 next night)
            </label>
            <select
              value={globalEndHour}
              onChange={(e) => handleGlobalEndChange(e.target.value)}
              className="w-full px-3 h-11 border border-slate-200 rounded-xl text-sm bg-slate-50/90 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-950 text-slate-950 font-mono"
            >
              {validGlobalEndOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isGlobalOvernight && (
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 leading-relaxed space-y-1">
            <div>
              <span className="font-semibold text-slate-950">Late-night continuation active:</span>{" "}
              Each day flows continuously from {globalStartHour} through{" "}
              {formatExtendedHour(globalEndHour)} ({globalActiveHours}h). Hours past midnight remain
              part of the same evening with venues genuinely open late.
            </div>
            {inputs.planType === "flights" && calcSummary?.absorbedNextMorning && (
              <div className="text-emerald-700 font-medium">
                Your overnight schedule already covers through {formatExtendedHour(globalEndHour)} into
                your departure window — planned as {calcSummary.daysDiff}{" "}
                {calcSummary.daysDiff === 1 ? "continuous day" : "days"} without adding an extra empty
                day.
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              className="rounded border-slate-300 text-slate-950 focus:ring-slate-950 w-4 h-4"
              checked={customizeDayHours}
              onChange={(e) => {
                userToggledCustomHoursRef.current = true;
                setCustomizeDayHours(e.target.checked);
              }}
            />
            <span className="text-xs font-medium text-slate-700">
              {hasMultipleLocations
                ? "Assign city/district & customize hours individually for each day"
                : "Customize start & end hours individually for each day"}
            </span>
          </label>
          {hasMultipleLocations && (
            <span className="text-[11px] font-medium text-emerald-700">
              Multi-location trip detected ({activeCities.length > 1 ? `${activeCities.length} cities` : `${activeDistricts.length} areas`})
            </span>
          )}
        </div>

        {customizeDayHours && (
          <div className="space-y-2.5 pt-2 max-h-96 overflow-y-auto pr-1">
            {dayHours.map((dh, index) => {
              const validEnds = getValidEndHourOptions(dh.startHour);
              const hrs = calculateActiveHours(dh.startHour, dh.endHour);

              // District options relevant to this day's assigned city
              const cityObjForDay =
                matchedCountryKey && dh.city
                  ? DESTINATIONS[matchedCountryKey]?.find(
                      (c) => c.name.toLowerCase() === dh.city?.toLowerCase()
                    )
                  : undefined;
              const dayDistrictChoices = Array.from(
                new Set([
                  ...activeDistricts.filter(
                    (d) =>
                      !cityObjForDay ||
                      cityObjForDay.districts.length === 0 ||
                      cityObjForDay.districts.some((cd) => cd.toLowerCase() === d.toLowerCase())
                  ),
                  ...(cityObjForDay?.districts || []),
                ])
              );
              const showCityPicker = activeCities.length > 1;
              const showDistrictPicker = dayDistrictChoices.length > 0;

              return (
                <div
                  key={dh.dayNumber}
                  className="flex flex-col gap-2.5 p-3.5 bg-slate-50 border border-slate-200 rounded-xl"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-950 min-w-[54px]">
                        Day {dh.dayNumber}
                      </span>

                      {showCityPicker && (
                        <select
                          aria-label={`City for Day ${dh.dayNumber}`}
                          value={dh.city || ""}
                          onChange={(e) => {
                            const val = e.target.value || undefined;
                            setDayHours((prev) =>
                              prev.map((item, i) =>
                                i === index ? { ...item, city: val, district: undefined } : item
                              )
                            );
                          }}
                          className="px-2.5 h-8 border border-slate-200 rounded-lg text-xs font-semibold bg-white text-slate-900"
                        >
                          <option value="">All selected cities</option>
                          {activeCities.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      )}

                      {showDistrictPicker && dayDistrictChoices.length > 0 && (
                        <select
                          aria-label={`District for Day ${dh.dayNumber}`}
                          value={dh.district || ""}
                          onChange={(e) => {
                            const val = e.target.value || undefined;
                            setDayHours((prev) =>
                              prev.map((item, i) =>
                                i === index ? { ...item, district: val } : item
                              )
                            );
                          }}
                          className="px-2.5 h-8 border border-slate-200 rounded-lg text-xs bg-white text-slate-700"
                        >
                          <option value="">Any area / All selected</option>
                          {dayDistrictChoices.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      {hrs}h · ~{dh.targetLocationsCount} stops
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Start hour for Day ${dh.dayNumber}`}
                      value={dh.startHour}
                      onChange={(e) => {
                        const val = e.target.value;
                        const nextValidEnds = getValidEndHourOptions(val);
                        setDayHours((prev) =>
                          prev.map((item, i) => {
                            if (i !== index) return item;
                            const nextEnd =
                              parseExtendedMinutes(item.endHour) < parseExtendedMinutes(val) + 120
                                ? nextValidEnds[Math.min(4, nextValidEnds.length - 1)]?.value || "24:00"
                                : item.endHour;
                            return {
                              ...item,
                              startHour: val,
                              endHour: nextEnd,
                              targetLocationsCount: calculateTargetLocationsForPace(val, nextEnd, pace),
                            };
                          })
                        );
                      }}
                      className="px-2.5 h-9 border border-slate-200 rounded-lg text-xs font-mono bg-white text-slate-800"
                    >
                      {START_HOUR_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <span className="text-slate-400 text-xs">→</span>
                    <select
                      aria-label={`End hour for Day ${dh.dayNumber}`}
                      value={dh.endHour}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDayHours((prev) =>
                          prev.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  endHour: val,
                                  targetLocationsCount: calculateTargetLocationsForPace(
                                    item.startHour,
                                    val,
                                    pace
                                  ),
                                }
                              : item
                          )
                        );
                      }}
                      className="px-2.5 h-9 border border-slate-200 rounded-lg text-xs font-mono bg-white text-slate-800"
                    >
                      {validEnds.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 5: Travel Concept / Styles */}
      <div className="pt-6 border-t border-slate-100 space-y-3.5">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <div>
            <label className="block text-sm font-semibold text-slate-950 font-display">
              Trip Focus &amp; Themes
            </label>
            <p className="text-xs text-slate-500 mt-0.5">
              Pick one or more themes in priority order — you can always customize any day later.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsCustomStyleActive(!isCustomStyleActive)}
            className="text-xs text-slate-950 underline underline-offset-2 font-semibold hover:text-slate-600"
          >
            {isCustomStyleActive ? "Back to Presets" : "Write Custom Theme"}
          </button>
        </div>

        {!isCustomStyleActive ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {PRESET_STYLES.map((style) => {
              const styleIndex = selectedStyles.indexOf(style.id);
              const isSelected = styleIndex !== -1;
              return (
                <button
                  key={style.id}
                  type="button"
                  onClick={() => handleStyleClick(style.id)}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    isSelected
                      ? "border-slate-950 bg-slate-50"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-xs text-slate-950">{style.label}</span>
                    {isSelected && (
                      <span className="text-[11px] font-mono font-bold text-slate-950 tabular-nums">
                        #{styleIndex + 1}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 leading-snug">{style.desc}</div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-1.5">
            <input
              type="text"
              required
              placeholder="e.g., Independent bookshops, vintage markets, modernist architecture, and local street food"
              className="w-full px-4 h-11 bg-slate-50/90 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-950 focus:bg-white transition-all text-sm font-medium text-slate-950 placeholder:text-slate-400"
              value={customStyle}
              onChange={(e) => setCustomStyle(e.target.value)}
            />
            <p className="text-xs text-slate-400">
              Your route will be tailored around this theme and your chosen daily pace.
            </p>
          </div>
        )}
      </div>

      {/* Submit */}
      {formValidationError && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-medium">
          {formValidationError}
        </div>
      )}
      <div className="pt-6 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          Upcoming local events and practical transit insights for your dates are gathered automatically.
        </p>
        <button
          type="submit"
          disabled={isLoading}
          className="w-full sm:w-auto px-7 py-3 bg-slate-950 hover:bg-slate-800 text-white font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shadow-xs"
        >
          {isLoading ? (
            <>
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              <span>Building Your Route &amp; Events...</span>
            </>
          ) : (
            <>
              <span>Build My Itinerary</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>
    </form>
  );
}
