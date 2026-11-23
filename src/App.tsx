import React, { useState, useEffect } from "react";
import {
  ItineraryData,
  LocationDetails,
  PlanInputs,
  UpcomingEvent,
} from "./types";
import PlanForm from "./components/PlanForm";
import MapVisualizer from "./components/MapVisualizer";
import NearbySpots from "./components/NearbySpots";
import DayPromptBar from "./components/DayPromptBar";
import PlaceGuideModal from "./components/PlaceGuideModal";
import CityResearchPanel from "./components/CityResearchPanel";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { OfflineIndicator } from "./components/OfflineIndicator";
import {
  MapPin,
  Calendar,
  Clock,
  ChevronRight,
  CheckCircle,
  RefreshCw,
  Trash2,
  BookOpen,
  EyeOff,
  AlertCircle,
  TrendingUp,
  ArrowLeft,
  Heart,
  Copy,
  ExternalLink,
  Check,
  X,
  Download,
  Layers,
  Search,
  Footprints,
  Plus,
  Compass,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { downloadKmlFile, buildGoogleMapsRouteUrl } from "./utils/googleMapsExport";
import {
  PACE_OPTIONS,
  STOP_CATEGORY_LABELS,
  formatExtendedHour,
  formatLegEstimate,
} from "./utils/timeUtils";

type MainView = "route" | "map" | "research" | "saved";

const ACTIVE_TRIP_STORAGE_KEY = "active_travel_session_v1";

export default function App() {
  const [itinerary, setItinerary] = useState<ItineraryData | null>(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_TRIP_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.itinerary || null;
    } catch {
      return null;
    }
  });
  const [inputs, setInputs] = useState<PlanInputs | null>(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_TRIP_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.inputs || null;
    } catch {
      return null;
    }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-persist active itinerary so mobile/Android tab suspension never loses the user's trip
  useEffect(() => {
    try {
      if (itinerary && inputs) {
        localStorage.setItem(ACTIVE_TRIP_STORAGE_KEY, JSON.stringify({ itinerary, inputs }));
      } else {
        localStorage.removeItem(ACTIVE_TRIP_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [itinerary, inputs]);

  // Toast feedback (replaces window.alert)
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  // Top-level view & day tab
  const [mainView, setMainView] = useState<MainView>("route");
  const [selectedDay, setSelectedDay] = useState<number | "all">(1);

  // Active modals & selected stop
  const [activeLocation, setActiveLocation] = useState<LocationDetails | null>(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_TRIP_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.itinerary?.days?.[0]?.locations?.[0] || null;
    } catch {
      return null;
    }
  });
  const [activeNearbyContext, setActiveNearbyContext] = useState<{
    location: LocationDetails;
    dayNumber: number;
  } | null>(null);
  const [activeGuideLocation, setActiveGuideLocation] = useState<LocationDetails | null>(null);

  // Per-day Undo stack for prompt edits
  const [dayUndoHistory, setDayUndoHistory] = useState<Record<number, LocationDetails[][]>>({});

  // Loading states for individual actions
  const [replacingLocName, setReplacingLocName] = useState<string | null>(null);
  const [isExpanding, setIsExpanding] = useState(false);

  // Inline confirm for clearing saved places (replaces window.confirm)
  const [confirmClearSaved, setConfirmClearSaved] = useState(false);

  // Export modal state
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportTitle, setExportTitle] = useState("");
  const [exportLocations, setExportLocations] = useState<LocationDetails[]>([]);
  const [isListCopied, setIsListCopied] = useState(false);
  const [isCsvDownloaded, setIsCsvDownloaded] = useState(false);
  const [isKmlDownloaded, setIsKmlDownloaded] = useState(false);

  // Saved past itineraries
  const [savedPlans, setSavedPlans] = useState<
    {
      id: string;
      title: string;
      savedAt: string;
      inputs: PlanInputs;
      itinerary: ItineraryData;
    }[]
  >(() => {
    try {
      const stored = localStorage.getItem("saved_travel_plans");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  // Saved bookmarked places
  const [savedPlaces, setSavedPlaces] = useState<LocationDetails[]>(() => {
    try {
      const stored = localStorage.getItem("saved_travel_places");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  // Save/load/delete plans
  const handleSavePlan = () => {
    if (!itinerary || !inputs) return;
    const planTitle = `${inputs.cities}, ${inputs.country} (${itinerary.days.length} Gün)`;
    const newPlan = {
      id: Date.now().toString(),
      title: planTitle,
      savedAt: new Date().toLocaleDateString("tr-TR", { hour: "2-digit", minute: "2-digit" }),
      inputs,
      itinerary,
    };

    setSavedPlans((prev) => {
      const exists = prev.find(
        (p) => p.inputs.cities === inputs.cities && p.inputs.arrivalDate === inputs.arrivalDate
      );
      const updated = exists
        ? prev.map((p) => (p.id === exists.id ? newPlan : p))
        : [newPlan, ...prev];
      localStorage.setItem("saved_travel_plans", JSON.stringify(updated));
      return updated;
    });
    showToast("Seyahat planı kaydedildi.");
  };

  const handleLoadPlan = (plan: (typeof savedPlans)[0]) => {
    setInputs(plan.inputs);
    setItinerary(plan.itinerary);
    setMainView("route");
    setSelectedDay(plan.itinerary.days?.[0]?.dayNumber ?? "all");
    if (plan.itinerary.days?.[0]?.locations?.[0]) {
      setActiveLocation(plan.itinerary.days[0].locations[0]);
    }
  };

  const handleDeletePlan = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSavedPlans((prev) => {
      const filtered = prev.filter((p) => p.id !== id);
      localStorage.setItem("saved_travel_plans", JSON.stringify(filtered));
      return filtered;
    });
  };

  const handleToggleSavePlace = (place: LocationDetails) => {
    setSavedPlaces((prev) => {
      const isSaved = prev.some((p) => p.name === place.name);
      const updated = isSaved ? prev.filter((p) => p.name !== place.name) : [...prev, place];
      localStorage.setItem("saved_travel_places", JSON.stringify(updated));
      return updated;
    });
  };

  // 1. Generate new itinerary
  const handleGenerate = async (formInputs: PlanInputs) => {
    setIsLoading(true);
    setError(null);
    setItinerary(null);
    setInputs(formInputs);
    setActiveLocation(null);
    setActiveNearbyContext(null);
    setActiveGuideLocation(null);
    setDayUndoHistory({});

    try {
      const response = await fetch("/api/generate-itinerary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formInputs),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Rota oluşturulurken bir hata oluştu.");
      }

      setItinerary(data);
      setMainView("route");
      // Open Day 1 directly so the per-day prompt bar & chronological route are immediately ready
      setSelectedDay(data.days?.[0]?.dayNumber ?? "all");

      if (data.days?.[0]?.locations?.[0]) {
        setActiveLocation(data.days[0].locations[0]);
      }
    } catch (err: any) {
      setError(err.message || "Rota oluşturulamadı.");
    } finally {
      setIsLoading(false);
    }
  };

  // 2. Expand itinerary with extra stops
  const handleExpandItinerary = async () => {
    if (!itinerary || !inputs) return;
    setIsExpanding(true);
    setError(null);

    try {
      const response = await fetch("/api/expand-itinerary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itinerary,
          travelStyle: inputs.travelStyle,
          cities: inputs.cities,
          country: inputs.country,
          districts: inputs.districts,
          pace: inputs.pace || "hizli",
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Rota genişletilirken hata oluştu.");
      }

      setItinerary(data);
      showToast("Her güne yeni duraklar eklendi.");
    } catch (err: any) {
      showToast(err.message || "Rota genişletilemedi.");
    } finally {
      setIsExpanding(false);
    }
  };

  // 3. Per-day prompt edits & Undo
  const pushUndoSnapshot = (dayNumber: number, currentLocs: LocationDetails[]) => {
    setDayUndoHistory((prev) => ({
      ...prev,
      [dayNumber]: [...(prev[dayNumber] || []), currentLocs],
    }));
  };

  const handleApplyUpdatedLocations = (dayNumber: number, newLocations: LocationDetails[]) => {
    if (!itinerary) return;
    const targetDay = itinerary.days.find((d) => d.dayNumber === dayNumber);
    if (targetDay) {
      pushUndoSnapshot(dayNumber, targetDay.locations);
    }

    const updatedDays = itinerary.days.map((d) =>
      d.dayNumber === dayNumber ? { ...d, locations: newLocations } : d
    );
    setItinerary({ ...itinerary, days: updatedDays });
    if (newLocations[0]) {
      setActiveLocation(newLocations[0]);
    }
    showToast(`Gün ${dayNumber} isteğinize göre güncellendi.`);
  };

  const handleAddSpotToDay = (dayNumber: number, spot: LocationDetails) => {
    if (!itinerary) return;
    const targetDay = itinerary.days.find((d) => d.dayNumber === dayNumber);
    if (!targetDay) return;

    pushUndoSnapshot(dayNumber, targetDay.locations);

    const updatedLocs = [...targetDay.locations, { ...spot, isVisited: false, isIgnored: false }];
    const updatedDays = itinerary.days.map((d) =>
      d.dayNumber === dayNumber ? { ...d, locations: updatedLocs } : d
    );
    setItinerary({ ...itinerary, days: updatedDays });
    setActiveLocation(spot);
    showToast(`"${spot.name}" Gün ${dayNumber} rotasına eklendi.`);
  };

  const handleUndoDayChange = (dayNumber: number) => {
    if (!itinerary) return;
    const stack = dayUndoHistory[dayNumber];
    if (!stack || stack.length === 0) return;

    const previousLocs = stack[stack.length - 1];
    setDayUndoHistory((prev) => ({
      ...prev,
      [dayNumber]: prev[dayNumber].slice(0, -1),
    }));

    const updatedDays = itinerary.days.map((d) =>
      d.dayNumber === dayNumber ? { ...d, locations: previousLocs } : d
    );
    setItinerary({ ...itinerary, days: updatedDays });
    showToast(`Gün ${dayNumber} önceki haline döndürüldü.`);
  };

  const handleRemoveStop = (dayNumber: number, locName: string) => {
    if (!itinerary) return;
    const targetDay = itinerary.days.find((d) => d.dayNumber === dayNumber);
    if (!targetDay) return;

    pushUndoSnapshot(dayNumber, targetDay.locations);
    const updatedLocs = targetDay.locations.filter((l) => l.name !== locName);
    const updatedDays = itinerary.days.map((d) =>
      d.dayNumber === dayNumber ? { ...d, locations: updatedLocs } : d
    );
    setItinerary({ ...itinerary, days: updatedDays });
    showToast(`"${locName}" plandan çıkarıldı.`);
  };

  // Add an upcoming event into the currently active day (or Day 1)
  const handleAddEventToDay = (event: UpcomingEvent) => {
    if (!itinerary || !inputs) return;
    const targetDayNum = typeof selectedDay === "number" ? selectedDay : itinerary.days[0]?.dayNumber || 1;
    const targetDay = itinerary.days.find((d) => d.dayNumber === targetDayNum);
    const fallbackLat = targetDay?.locations?.[0]?.lat || 0;
    const fallbackLng = targetDay?.locations?.[0]?.lng || 0;

    const eventLoc: LocationDetails = {
      name: event.name,
      description: event.description,
      anecdote: `${event.category} · ${event.dateRange}`,
      duration: "2 Saat",
      lat: fallbackLat,
      lng: fallbackLng,
      suggestedTime: "19:30 - 21:30",
      address: event.venue ? `${event.venue}, ${inputs.cities}` : inputs.cities,
      category: "etkinlik",
      practicalTip: "Bilet ve giriş saatlerini etkinlik sayfasından kontrol edebilirsin.",
      extraPlaces: [],
    };

    handleAddSpotToDay(targetDayNum, eventLoc);
    setMainView("route");
    setSelectedDay(targetDayNum);
  };

  // 4. Toggle Visited
  const handleToggleVisited = (dayNum: number, locName: string) => {
    if (!itinerary) return;
    const updatedDays = itinerary.days.map((day) =>
      day.dayNumber === dayNum
        ? {
            ...day,
            locations: day.locations.map((loc) =>
              loc.name === locName ? { ...loc, isVisited: !loc.isVisited } : loc
            ),
          }
        : day
    );
    setItinerary({ ...itinerary, days: updatedDays });
  };

  // 5. Request Alternative
  const handleRequestAlternative = async (dayNum: number, currentLoc: LocationDetails) => {
    if (!itinerary) return;
    setReplacingLocName(currentLoc.name);

    try {
      const existingNames = itinerary.days.flatMap((d) => d.locations.map((l) => l.name));
      const response = await fetch("/api/alternative", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPlaceName: currentLoc.name,
          travelStyle: inputs?.travelStyle,
          cities: inputs?.cities,
          country: inputs?.country,
          districts: inputs?.districts,
          pace: inputs?.pace || "orta",
          suggestedTime: currentLoc.suggestedTime,
          existingNames,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Alternatif mekan alınamadı.");
      }

      const alternativeLoc: LocationDetails = data;
      const targetDay = itinerary.days.find((d) => d.dayNumber === dayNum);
      if (targetDay) {
        pushUndoSnapshot(dayNum, targetDay.locations);
      }

      const updatedDays = itinerary.days.map((day) =>
        day.dayNumber === dayNum
          ? {
              ...day,
              locations: day.locations.map((loc) =>
                loc.name === currentLoc.name
                  ? { ...alternativeLoc, isVisited: false, isIgnored: false }
                  : loc
              ),
            }
          : day
      );

      setItinerary({ ...itinerary, days: updatedDays });
      setActiveLocation(alternativeLoc);
      showToast(`"${alternativeLoc.name}" ile değiştirildi.`);
    } catch (err: any) {
      showToast(err.message || "Alternatif bulunamadı.");
    } finally {
      setReplacingLocName(null);
    }
  };

  // Export modal helpers
  const handleOpenExportModal = () => {
    if (!itinerary || !inputs) return;
    const title = `${inputs.cities}${inputs.districts ? ` - ${inputs.districts}` : ""} Rota Listesi`;
    setExportTitle(title);

    let locs: LocationDetails[] = [];
    if (mainView === "saved") {
      locs = savedPlaces;
    } else if (selectedDay === "all") {
      itinerary.days.forEach((d) => {
        locs = [...locs, ...d.locations];
      });
    } else {
      const dayData = itinerary.days.find((d) => d.dayNumber === selectedDay);
      if (dayData) locs = dayData.locations;
    }

    setExportLocations(locs);
    setIsExportModalOpen(true);
  };

  const handleDownloadCsv = () => {
    if (exportLocations.length === 0) return;
    const header = "Name,Address,Latitude,Longitude,Time,Description\n";
    const rows = exportLocations
      .map((l) => {
        const q = (v?: string) => `"${(v || "").replace(/"/g, '""')}"`;
        return `${q(l.name)},${q(l.address)},${l.lat || ""},${l.lng || ""},${q(l.suggestedTime)},${q(l.description)}`;
      })
      .join("\n");

    const blob = new Blob(["\uFEFF" + header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${exportTitle.replace(/[^a-zA-Z0-9ığüşöçİĞÜŞÖÇ_ -]/g, "")}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setIsCsvDownloaded(true);
    setTimeout(() => setIsCsvDownloaded(false), 2500);
  };

  const handleDownloadKml = () => {
    if (exportLocations.length === 0) return;
    downloadKmlFile(exportLocations, exportTitle);
    setIsKmlDownloaded(true);
    setTimeout(() => setIsKmlDownloaded(false), 2500);
  };

  const getDayAccent = (color: string) => {
    const map: Record<string, string> = {
      emerald: "bg-emerald-600",
      amber: "bg-amber-600",
      rose: "bg-rose-600",
      indigo: "bg-indigo-600",
      purple: "bg-purple-600",
      cyan: "bg-cyan-600",
      violet: "bg-violet-600",
      blue: "bg-blue-600",
    };
    return map[color] || "bg-slate-900";
  };

  const activePaceMeta = PACE_OPTIONS.find((p) => p.id === (inputs?.pace || itinerary?.pace || "orta"));
  const eventsCount = itinerary?.insights?.events?.length || 0;
  const mapSelectedDay: number | "all" | "saved" = mainView === "saved" ? "saved" : selectedDay;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 antialiased flex flex-col">
      {/* Top Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-15 flex items-center justify-between gap-8">
          {/* Zone 1: Single text brand wordmark */}
          <button
            type="button"
            onClick={() => {
              if (itinerary) setMainView("route");
            }}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Tatil Planlayıcısı
          </button>

          {/* Zone 2: Clean single-line navigation links */}
          {itinerary && (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
              <button
                type="button"
                onClick={() => setMainView("route")}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  mainView === "route"
                    ? "text-slate-900 border-slate-900 font-semibold"
                    : "border-transparent hover:text-slate-900"
                }`}
              >
                Rota Planı
              </button>
              <button
                type="button"
                onClick={() => setMainView("research")}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  mainView === "research"
                    ? "text-slate-900 border-slate-900 font-semibold"
                    : "border-transparent hover:text-slate-900"
                }`}
              >
                Etkinlikler &amp; Araştırma{eventsCount > 0 ? ` (${eventsCount})` : ""}
              </button>
              <button
                type="button"
                onClick={() => setMainView("saved")}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  mainView === "saved"
                    ? "text-slate-900 border-slate-900 font-semibold"
                    : "border-transparent hover:text-slate-900"
                }`}
              >
                Kaydedilenler ({savedPlaces.length})
              </button>
            </nav>
          )}

          {/* Zone 3: Install & Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            {itinerary && (
              <button
                type="button"
                onClick={() => {
                  setItinerary(null);
                  setInputs(null);
                  setActiveLocation(null);
                  setMainView("route");
                }}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Yeni Plan</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Non-blocking Toast Feedback */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 max-w-sm"
          >
            <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 flex-1">
        <AnimatePresence mode="wait">
          {!itinerary ? (
            <motion.div
              key="form-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              <PlanForm onSubmit={handleGenerate} isLoading={isLoading} />

              {error && (
                <div className="max-w-4xl mx-auto mt-6 p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-start gap-2.5 text-xs font-medium">
                  <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Hata:</span> {error}
                  </div>
                </div>
              )}

              {/* Saved Plans */}
              {savedPlans.length > 0 && (
                <div className="max-w-4xl mx-auto mt-8 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">Kaydedilen Seyahat Planlarım</h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Daha önce oluşturduğun rotalara kaldığın yerden devam et.
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {savedPlans.map((plan) => (
                      <div
                        key={plan.id}
                        onClick={() => handleLoadPlan(plan)}
                        className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer flex flex-col justify-between group"
                      >
                        <div>
                          <div className="flex justify-between items-start gap-2">
                            <h3 className="text-sm font-bold text-slate-900 truncate">
                              {plan.inputs.cities}, {plan.inputs.country}
                            </h3>
                            <button
                              type="button"
                              onClick={(e) => handleDeletePlan(plan.id, e)}
                              className="text-slate-400 hover:text-rose-600 p-1 rounded-lg hover:bg-rose-50 transition-colors"
                              title="Planı Sil"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="text-xs text-slate-500 mt-1">
                            {plan.itinerary.days.length} Gün · {plan.inputs.travelStyle}
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-3 pt-2.5 border-t border-slate-200/70 flex items-center justify-between">
                          <span className="font-mono tabular-nums">{plan.savedAt}</span>
                          <span className="text-slate-900 font-semibold group-hover:underline inline-flex items-center gap-0.5">
                            Planı Aç <ChevronRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="itinerary-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="space-y-6"
            >
              {/* Mobile / Tablet View Switcher (includes direct Harita tab for Samsung/Android phones) */}
              <div className="flex lg:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-xl sticky top-16 z-30 backdrop-blur-sm">
                <button
                  type="button"
                  onClick={() => setMainView("route")}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    mainView === "route" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                  }`}
                >
                  Rota
                </button>
                <button
                  type="button"
                  onClick={() => setMainView("map")}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    mainView === "map" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                  }`}
                >
                  Harita
                </button>
                <button
                  type="button"
                  onClick={() => setMainView("research")}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    mainView === "research" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                  }`}
                >
                  Etkinlik
                </button>
                <button
                  type="button"
                  onClick={() => setMainView("saved")}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    mainView === "saved" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                  }`}
                >
                  Kayıtlı ({savedPlaces.length})
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
                {/* Left Column (7 cols): Trip Summary, Day Prompt, Timeline OR Research */}
                <div className={`lg:col-span-7 space-y-5 ${mainView === "map" ? "hidden lg:block" : "block"}`}>
                  {/* Trip Summary Header Card */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {inputs?.arrivalDate} – {inputs?.departureDate} · {itinerary.days.length} Gün · ~{itinerary.availableHours} saat net keşif
                        </div>
                        <h1 className="text-xl font-bold text-slate-900 mt-1">
                          {inputs?.cities}
                          {inputs?.districts ? ` (${inputs.districts})` : ""}, {inputs?.country}
                        </h1>
                        <div className="text-xs text-slate-500 mt-1">
                          {inputs?.travelStyle} · Tempo: {activePaceMeta?.label || "Orta Tempo"}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSavePlan}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 transition-colors whitespace-nowrap"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          <span>Planı Kaydet</span>
                        </button>
                        <button
                          type="button"
                          disabled={isExpanding}
                          onClick={handleExpandItinerary}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition-colors disabled:opacity-50 whitespace-nowrap"
                        >
                          {isExpanding ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              <span>Ekleniyor...</span>
                            </>
                          ) : (
                            <>
                              <TrendingUp className="w-3.5 h-3.5" />
                              <span>Daha Çok Durak Ekle</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Quick Upcoming Events Callout Strip (if events found) */}
                    {mainView === "route" && eventsCount > 0 && (
                      <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="text-xs text-slate-700">
                          <span className="font-semibold text-slate-900">
                            Tarihlerinize denk gelen {eventsCount} güncel etkinlik bulundu:
                          </span>{" "}
                          <span className="text-slate-500">
                            {itinerary.insights?.events
                              .slice(0, 2)
                              .map((e) => e.name)
                              .join(" · ")}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setMainView("research")}
                          className="text-xs font-semibold text-slate-900 underline underline-offset-2 hover:text-slate-600 whitespace-nowrap shrink-0 self-start sm:self-center"
                        >
                          Etkinlikleri &amp; Kaynakları İncele
                        </button>
                      </div>
                    )}
                  </div>

                  {/* VIEW 1: RESEARCH & UPCOMING EVENTS */}
                  {mainView === "research" && inputs && (
                    <CityResearchPanel
                      insights={itinerary.insights}
                      inputs={inputs}
                      onAddEventToDay={handleAddEventToDay}
                    />
                  )}

                  {/* VIEW 2: SAVED PLACES */}
                  {mainView === "saved" && (
                    <div className="space-y-4">
                      {savedPlaces.length === 0 ? (
                        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
                          <Heart className="w-6 h-6 text-slate-300 mx-auto" />
                          <h3 className="text-sm font-bold text-slate-900">Kaydedilen Mekan Yok</h3>
                          <p className="text-xs text-slate-500 max-w-sm mx-auto">
                            Rota duraklarındaki kalp butonuna basarak favori yerlerini ayrı bir listede toplayabilirsin.
                          </p>
                        </div>
                      ) : (
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <span className="text-xs font-bold text-slate-900">
                              Kaydedilen Mekanlar ({savedPlaces.length})
                            </span>
                            {confirmClearSaved ? (
                              <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-500">Emin misin?</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSavedPlaces([]);
                                    localStorage.removeItem("saved_travel_places");
                                    setConfirmClearSaved(false);
                                    showToast("Kaydedilen mekanlar temizlendi.");
                                  }}
                                  className="text-rose-600 font-semibold hover:underline"
                                >
                                  Evet, Temizle
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmClearSaved(false)}
                                  className="text-slate-500 hover:text-slate-900"
                                >
                                  Vazgeç
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmClearSaved(true)}
                                className="text-xs text-rose-600 hover:underline font-semibold"
                              >
                                Tümünü Temizle
                              </button>
                            )}
                          </div>

                          <div className="divide-y divide-slate-100">
                            {savedPlaces.map((loc, idx) => (
                              <div
                                key={`saved-${loc.name}-${idx}`}
                                onClick={() => setActiveLocation(loc)}
                                className="py-4 first:pt-0 last:pb-0 space-y-2 cursor-pointer"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="text-xs font-mono text-slate-500 tabular-nums">
                                      {loc.suggestedTime} · {loc.duration}
                                    </div>
                                    <h4 className="text-sm font-bold text-slate-900 mt-0.5">
                                      {loc.name}
                                    </h4>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleToggleSavePlace(loc);
                                    }}
                                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                                    title="Listeden çıkar"
                                  >
                                    <Heart className="w-4 h-4 fill-current" />
                                  </button>
                                </div>
                                <p className="text-xs text-slate-600 leading-relaxed">
                                  {loc.description}
                                </p>
                                <div className="flex flex-wrap items-center gap-3 pt-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveGuideLocation(loc);
                                    }}
                                    className="text-xs font-semibold text-slate-900 hover:underline inline-flex items-center gap-1"
                                  >
                                    <BookOpen className="w-3.5 h-3.5" />
                                    <span>Rehber &amp; Kaynaklar</span>
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* VIEW 3: MAIN ROUTE PLAN */}
                  {(mainView === "route" || mainView === "map") && (
                    <>
                      {/* Day Selector Bar */}
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        {itinerary.days.map((day) => {
                          const isActive = selectedDay === day.dayNumber;
                          return (
                            <button
                              key={`tab-${day.dayNumber}`}
                              type="button"
                              onClick={() => {
                                setSelectedDay(day.dayNumber);
                                if (day.locations?.[0]) setActiveLocation(day.locations[0]);
                              }}
                              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 border ${
                                isActive
                                  ? "bg-slate-900 border-slate-900 text-white"
                                  : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full ${
                                  isActive ? "bg-white" : getDayAccent(day.color)
                                }`}
                              />
                              <span>Gün {day.dayNumber}</span>
                              <span
                                className={`font-mono text-[11px] tabular-nums ${
                                  isActive ? "text-slate-300" : "text-slate-400"
                                }`}
                              >
                                ({day.locations.length})
                              </span>
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() => setSelectedDay("all")}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
                            selectedDay === "all"
                              ? "bg-slate-900 border-slate-900 text-white"
                              : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          Tüm Günler
                        </button>
                      </div>

                      {/* Render Active Day(s) */}
                      {itinerary.days.map((day) => {
                        if (selectedDay !== "all" && selectedDay !== day.dayNumber) return null;

                        const dayStartLabel = day.startHour || inputs?.globalStartHour || "09:00";
                        const dayEndLabel = formatExtendedHour(
                          day.endHour || inputs?.globalEndHour || "23:00"
                        );

                        return (
                          <div key={`day-${day.dayNumber}`} className="space-y-4">
                            {/* Day Title & Schedule Bar */}
                            <div className="flex flex-wrap items-baseline justify-between gap-2 pt-1">
                              <div>
                                <div className="text-xs font-mono text-slate-500 tabular-nums">
                                  Gün {day.dayNumber}
                                  {day.date ? ` · ${day.date}` : ""} · {dayStartLabel} → {dayEndLabel}
                                </div>
                                <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                                  {day.title}
                                </h2>
                              </div>
                              {selectedDay === "all" && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedDay(day.dayNumber)}
                                  className="text-xs font-semibold text-slate-700 hover:text-slate-950 underline underline-offset-2"
                                >
                                  Bu Günü Özelleştir →
                                </button>
                              )}
                            </div>

                            {/* Per-Day Natural Language Prompt Bar (shown whenever viewing a specific day) */}
                            {selectedDay === day.dayNumber && inputs && (
                              <DayPromptBar
                                day={day}
                                inputs={inputs}
                                onApplyUpdatedLocations={handleApplyUpdatedLocations}
                                onAddSuggestedSpot={handleAddSpotToDay}
                                onUndoLastChange={handleUndoDayChange}
                                canUndo={(dayUndoHistory[day.dayNumber]?.length || 0) > 0}
                              />
                            )}

                            {/* Chronological Stops Timeline */}
                            <div className="space-y-3">
                              {day.locations.map((loc, idx) => {
                                const prevLoc = idx > 0 ? day.locations[idx - 1] : null;
                                const legText = prevLoc ? formatLegEstimate(prevLoc, loc) : loc.transportFromPrev;
                                const isReplacing = replacingLocName === loc.name;
                                const isSelected = activeLocation?.name === loc.name;
                                const isSaved = savedPlaces.some((p) => p.name === loc.name);

                                return (
                                  <React.Fragment key={`${day.dayNumber}-${loc.name}-${idx}`}>
                                    {/* Step-by-step Transit Connector between stops */}
                                    {idx > 0 && legText && (
                                      <div className="pl-5 flex items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                                        <span className="w-px h-4 bg-slate-300 inline-block" />
                                        <Footprints className="w-3 h-3 text-slate-400" />
                                        <span className="font-sans">{legText}</span>
                                      </div>
                                    )}

                                    {/* Stop Card */}
                                    <div
                                      onClick={() => setActiveLocation(loc)}
                                      className={`bg-white border rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer ${
                                        isSelected
                                          ? "border-slate-900"
                                          : "border-slate-200 hover:border-slate-300"
                                      } ${loc.isVisited ? "opacity-65" : ""}`}
                                    >
                                      {/* Clean Unboxed Metadata Line */}
                                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                                          <span className="font-bold text-slate-900">
                                            {idx + 1}.
                                          </span>
                                          <span>{loc.suggestedTime}</span>
                                          {loc.isNextDay && (
                                            <span className="text-indigo-700 font-semibold font-sans">
                                              · Ertesi gece
                                            </span>
                                          )}
                                          <span>·</span>
                                          <span>{loc.duration}</span>
                                          {loc.category && STOP_CATEGORY_LABELS[loc.category] && (
                                            <>
                                              <span>·</span>
                                              <span className="font-sans text-slate-600">
                                                {STOP_CATEGORY_LABELS[loc.category]}
                                              </span>
                                            </>
                                          )}
                                        </div>

                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleToggleSavePlace(loc);
                                            }}
                                            className={`p-1.5 rounded-lg transition-colors ${
                                              isSaved
                                                ? "text-rose-600 bg-rose-50"
                                                : "text-slate-400 hover:text-rose-600 hover:bg-slate-50"
                                            }`}
                                            title={isSaved ? "Kaydedilenlerden çıkar" : "Favorilere kaydet"}
                                          >
                                            <Heart className={`w-3.5 h-3.5 ${isSaved ? "fill-current" : ""}`} />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleRemoveStop(day.dayNumber, loc.name);
                                            }}
                                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-50 transition-colors"
                                            title="Bu durağı plandan çıkar"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>

                                      {/* Title & Address */}
                                      <div className="mt-3 space-y-1">
                                        <h3
                                          className={`text-base font-bold text-slate-900 ${
                                            loc.isVisited ? "line-through text-slate-500" : ""
                                          }`}
                                        >
                                          {loc.name}
                                        </h3>
                                        {loc.address && (
                                          <p className="text-xs text-slate-500 flex items-center gap-1.5">
                                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                            <span className="truncate">{loc.address}</span>
                                          </p>
                                        )}
                                      </div>

                                      {/* Description */}
                                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed mt-2.5">
                                        {loc.description}
                                      </p>

                                      {/* Practical Tip & Anecdote */}
                                      {(loc.practicalTip || loc.anecdote) && (
                                        <div className="mt-3 pt-3 border-t border-slate-100 space-y-1.5 text-xs">
                                          {loc.practicalTip && (
                                            <p className="text-slate-700">
                                              <span className="font-semibold text-slate-900">
                                                Pratik Not:
                                              </span>{" "}
                                              {loc.practicalTip}
                                            </p>
                                          )}
                                          {loc.anecdote && (
                                            <p className="text-slate-500 italic">{loc.anecdote}</p>
                                          )}
                                        </div>
                                      )}

                                      {/* Extra nearby spots inline */}
                                      {loc.extraPlaces && loc.extraPlaces.length > 0 && (
                                        <div className="mt-2.5 text-[11px] text-slate-500">
                                          <span className="font-semibold text-slate-700">
                                            Yol üstü ek noktalar:
                                          </span>{" "}
                                          {loc.extraPlaces.join(" · ")}
                                        </div>
                                      )}

                                      {/* Actions Row */}
                                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3.5 mt-3.5 border-t border-slate-100">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setActiveGuideLocation(loc);
                                            }}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-white transition-colors whitespace-nowrap"
                                          >
                                            <BookOpen className="w-3.5 h-3.5" />
                                            <span>Rehber &amp; Kaynaklar</span>
                                          </button>

                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setActiveNearbyContext({
                                                location: loc,
                                                dayNumber: day.dayNumber,
                                              });
                                            }}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 transition-colors whitespace-nowrap"
                                          >
                                            <Compass className="w-3.5 h-3.5" />
                                            <span>Çevreyi Keşfet</span>
                                          </button>
                                        </div>

                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleToggleVisited(day.dayNumber, loc.name);
                                            }}
                                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                                              loc.isVisited
                                                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                                : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                                            }`}
                                          >
                                            <CheckCircle className="w-3.5 h-3.5" />
                                            <span>{loc.isVisited ? "Gidildi" : "Gidildi"}</span>
                                          </button>

                                          <button
                                            type="button"
                                            disabled={isReplacing}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleRequestAlternative(day.dayNumber, loc);
                                            }}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors disabled:opacity-50 whitespace-nowrap"
                                          >
                                            {isReplacing ? (
                                              <>
                                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                <span>Aranıyor...</span>
                                              </>
                                            ) : (
                                              <>
                                                <EyeOff className="w-3.5 h-3.5" />
                                                <span>Değiştir</span>
                                              </>
                                            )}
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  </React.Fragment>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>

                {/* Right Column (5 cols): Sticky Self-Contained Interactive Map */}
                <div className={`lg:col-span-5 ${mainView === "map" ? "block" : "hidden lg:block"}`}>
                  <div className="lg:sticky lg:top-20 space-y-4">
                    {/* Mobile Day Switcher inside Harita tab */}
                    <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto pb-1">
                      {itinerary.days.map((day) => {
                        const isActive = selectedDay === day.dayNumber;
                        return (
                          <button
                            key={`map-tab-${day.dayNumber}`}
                            type="button"
                            onClick={() => {
                              setSelectedDay(day.dayNumber);
                              if (day.locations?.[0]) setActiveLocation(day.locations[0]);
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 border ${
                              isActive
                                ? "bg-slate-900 border-slate-900 text-white"
                                : "bg-white border-slate-200 text-slate-700"
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                isActive ? "bg-white" : getDayAccent(day.color)
                              }`}
                            />
                            <span>Gün {day.dayNumber}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setSelectedDay("all")}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
                          selectedDay === "all"
                            ? "bg-slate-900 border-slate-900 text-white"
                            : "bg-white border-slate-200 text-slate-600"
                        }`}
                      >
                        Tümü
                      </button>
                    </div>

                    <MapVisualizer
                      itinerary={itinerary}
                      selectedDay={mapSelectedDay}
                      activeLocation={activeLocation}
                      city={inputs?.cities || ""}
                      country={inputs?.country || ""}
                      savedPlaces={savedPlaces}
                      onSelectLocation={(loc) => setActiveLocation(loc)}
                      onOpenPlaceGuide={(loc) => setActiveGuideLocation(loc)}
                      onOpenExportModal={handleOpenExportModal}
                    />

                    {/* Quick Jump to In-App City Research */}
                    {mainView !== "research" && (
                      <button
                        type="button"
                        onClick={() => setMainView("research")}
                        className="w-full p-4 bg-white border border-slate-200 hover:border-slate-300 rounded-2xl text-left flex items-center justify-between gap-3 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Search className="w-4 h-4 text-slate-500 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900">
                              Şehir Hakkında Araştır &amp; Etkinliklere Bak
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              Ulaşım, bilet, yaklaşan etkinlikler ve dış kaynaklar tek ekranda
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Nearby Spots Modal (with 1-click Add to Route) */}
      <AnimatePresence>
        {activeNearbyContext && (
          <NearbySpots
            location={activeNearbyContext.location}
            city={inputs?.cities}
            country={inputs?.country}
            onClose={() => setActiveNearbyContext(null)}
            onAddPlaceToRoute={(spot) =>
              handleAddSpotToDay(activeNearbyContext.dayNumber, spot)
            }
          />
        )}
      </AnimatePresence>

      {/* In-App Deep Place Guide Modal (Replaces Google Search) */}
      <AnimatePresence>
        {activeGuideLocation && (
          <PlaceGuideModal
            location={activeGuideLocation}
            city={inputs?.cities}
            country={inputs?.country}
            arrivalDate={inputs?.arrivalDate}
            onClose={() => setActiveGuideLocation(null)}
          />
        )}
      </AnimatePresence>

      {/* Optional Export Modal (KML / CSV / Clean Text / External Map Route) */}
      <AnimatePresence>
        {isExportModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsExportModalOpen(false)}
              className="absolute inset-0 bg-slate-950/55 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 12 }}
              className="relative w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-2xl p-6 space-y-5 z-10 max-h-[85vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{exportTitle}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {exportLocations.length} durak · İstersen çevrimdışı dosya olarak indir veya metin kopyala.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsExportModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={handleDownloadKml}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold rounded-xl transition-colors"
                >
                  <Layers className="w-4 h-4" />
                  <span>{isKmlDownloaded ? "KML İndirildi" : ".KML İndir"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold rounded-xl transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>{isCsvDownloaded ? "CSV İndirildi" : ".CSV İndir"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const text = exportLocations
                      .map((l, i) => `${i + 1}. ${l.suggestedTime} - ${l.name} (${l.address || ""})`)
                      .join("\n");
                    navigator.clipboard.writeText(text);
                    setIsListCopied(true);
                    setTimeout(() => setIsListCopied(false), 2500);
                  }}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl transition-colors"
                >
                  {isListCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  <span>{isListCopied ? "Kopyalandı" : "Metin Kopyala"}</span>
                </button>
              </div>

              {exportLocations.length > 0 && (
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500">Harici haritada yürüyüş rotası aç:</span>
                  <a
                    href={buildGoogleMapsRouteUrl(exportLocations, inputs?.cities || "")}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 underline underline-offset-2 hover:text-slate-600"
                  >
                    <span>Harici Navigasyon</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Offline Connectivity Banner */}
      <OfflineIndicator />

      {/* Clean Minimal Footer */}
      <footer className="bg-white border-t border-slate-200 py-5 mt-12 text-center text-xs text-slate-400">
        Tatil Planlayıcısı &copy; {new Date().getFullYear()}
      </footer>
    </div>
  );
}
