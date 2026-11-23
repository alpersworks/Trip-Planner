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
  formatExtendedHour,
  isOvernightEndHour,
  parseExtendedMinutes,
} from "../utils/timeUtils";

interface PlanFormProps {
  onSubmit: (inputs: PlanInputs) => void;
  isLoading: boolean;
}

const PRESET_STYLES = [
  { id: "Genel", label: "Genel", desc: "Şehrin en sevilen simge yapıları ve dengeli keşif" },
  { id: "Yeme-İçme Odaklı", label: "Yeme-İçme", desc: "Yerel lokantalar, sokak lezzetleri ve kahveciler" },
  { id: "Kültür Odaklı", label: "Kültür & Sanat", desc: "Müzeler, tarihi yapılar, galeriler ve mimari" },
  { id: "Romantizm Odaklı", label: "Romantik", desc: "Manzaralı teraslar, sakin caddeler, akşam yürüyüşleri" },
  { id: "Doğa Gezisi Odaklı", label: "Doğa & Park", desc: "Bahçeler, sahil yürüyüşleri, şehir içi yeşil rotalar" },
  { id: "Şehir Odaklı", label: "Şehir & Yaşam", desc: "Canlı meydanlar, lokal semtler, butikler ve gece hayatı" },
  { id: "Genel Keşif Odaklı", label: "Gizli Köşeler", desc: "Turistik rotaların dışında kalan lokal ve özgün yerler" },
];

const QUICK_HOUR_PRESETS = [
  { label: "Standart (09:00 – 22:00)", start: "09:00", end: "22:00" },
  { label: "Uzun Gün (09:30 – 00:00)", start: "09:30", end: "24:00" },
  { label: "Gece Kuşu (10:30 – 03:00)", start: "10:30", end: "27:00" },
  { label: "Sabah → Gece (09:00 – 04:00)", start: "09:00", end: "28:00" },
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
    travelStyle: "Genel",
    pace: "orta",
  });

  const [selectedStyles, setSelectedStyles] = useState<string[]>(["Genel"]);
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

  const [calcSummary, setCalcSummary] = useState<{
    totalHours: number;
    availableHours: number;
    daysDiff: number;
  } | null>(null);

  // Destination lookup helpers
  const matchedCountryKey =
    Object.keys(DESTINATIONS).find(
      (c) => c.toLowerCase() === inputs.country.trim().toLowerCase()
    ) ||
    Object.keys(DESTINATIONS).find((c) =>
      c.toLowerCase().includes(inputs.country.trim().toLowerCase())
    ) ||
    null;

  const countriesList = Object.keys(DESTINATIONS);
  const filteredCountries = countriesList.filter((c) =>
    c.toLowerCase().includes(inputs.country.toLowerCase())
  );

  const countryCities = matchedCountryKey ? DESTINATIONS[matchedCountryKey] : [];

  const activeCities = inputs.cities
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);

  const getLastSegment = (val: string) => {
    if (!val) return "";
    const segments = val.split(",");
    return segments[segments.length - 1].trim().toLowerCase();
  };

  const lastCitySegment = getLastSegment(inputs.cities);
  const filteredCities = countryCities.filter((city) =>
    city.name.toLowerCase().includes(lastCitySegment)
  );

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
  const filteredDistricts = availableDistricts.filter((dist) =>
    dist.toLowerCase().includes(lastDistrictSegment)
  );

  const selectCountry = (countryName: string) => {
    setInputs((prev) => ({
      ...prev,
      country: countryName,
      cities: "",
    }));
    setDistricts("");
    setIsCountryOpen(false);
  };

  const toggleCity = (cityName: string) => {
    const currentCities = inputs.cities
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);

    const updatedCities = currentCities.includes(cityName)
      ? currentCities.filter((c) => c !== cityName)
      : [...currentCities, cityName];

    setInputs((prev) => ({
      ...prev,
      cities: updatedCities.join(", "),
    }));

    if (matchedCountryKey) {
      const remainingCityDistricts = new Set<string>();
      updatedCities.forEach((city) => {
        const cityObj = DESTINATIONS[matchedCountryKey]?.find(
          (co) => co.name.toLowerCase() === city.toLowerCase()
        );
        if (cityObj) {
          cityObj.districts.forEach((d) => remainingCityDistricts.add(d.toLowerCase()));
        }
      });

      const currentDistricts = districts
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean);
      const updatedDistricts = currentDistricts.filter((d) =>
        remainingCityDistricts.has(d.toLowerCase())
      );
      setDistricts(updatedDistricts.join(", "));
    }
  };

  const toggleDistrict = (districtName: string) => {
    const currentDistricts = districts
      .split(",")
      .map((d) => d.trim())
      .filter(Boolean);
    const updatedDistricts = currentDistricts.includes(districtName)
      ? currentDistricts.filter((d) => d !== districtName)
      : [...currentDistricts, districtName];
    setDistricts(updatedDistricts.join(", "));
  };

  // Set default dates
  useEffect(() => {
    const today = new Date();
    const formattedToday = today.toISOString().split("T")[0];
    const threeDaysLater = new Date();
    threeDaysLater.setDate(today.getDate() + 3);
    const formattedFuture = threeDaysLater.toISOString().split("T")[0];

    setInputs((prev) => ({
      ...prev,
      arrivalDate: formattedToday,
      departureDate: formattedFuture,
    }));
  }, []);

  // Calculate dynamic flight transit details
  useEffect(() => {
    if (inputs.arrivalDate && inputs.departureDate && inputs.arrivalTime && inputs.departureTime) {
      const start = new Date(`${inputs.arrivalDate}T${inputs.arrivalTime}`);
      const end = new Date(`${inputs.departureDate}T${inputs.departureTime}`);

      if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && end > start) {
        const diffMs = end.getTime() - start.getTime();
        const totalHours = Math.round(diffMs / (1000 * 60 * 60));
        const availableHours = Math.max(0, Math.round((totalHours - 4.5) * 10) / 10);
        const daysDiff = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));

        setCalcSummary({ totalHours, availableHours, daysDiff });

        if (inputs.planType === "days") {
          setInputs((prev) => ({ ...prev, daysCount: Math.min(14, daysDiff) }));
        }
      } else {
        setCalcSummary(null);
      }
    } else {
      setCalcSummary(null);
    }
  }, [inputs.arrivalDate, inputs.arrivalTime, inputs.departureDate, inputs.departureTime, inputs.planType]);

  // Safe handler when start hour changes: ensure endHour stays strictly after startHour + 2h
  const handleGlobalStartChange = (newStart: string) => {
    setGlobalStartHour(newStart);
    const validEnds = getValidEndHourOptions(newStart);
    let nextEnd = globalEndHour;
    if (parseExtendedMinutes(globalEndHour) < parseExtendedMinutes(newStart) + 120) {
      nextEnd = validEnds[Math.min(4, validEnds.length - 1)]?.value || "24:00";
      setGlobalEndHour(nextEnd);
    }
  };

  // Keep dayHours synced with dayCount, global hours, and pace
  const actualDaysCount = inputs.planType === "days" ? inputs.daysCount : calcSummary?.daysDiff || 3;
  useEffect(() => {
    setDayHours((prev) => {
      const updated = [...prev];
      if (updated.length < actualDaysCount) {
        for (let i = updated.length + 1; i <= actualDaysCount; i++) {
          updated.push({
            dayNumber: i,
            startHour: globalStartHour,
            endHour: globalEndHour,
            targetLocationsCount: calculateTargetLocationsForPace(globalStartHour, globalEndHour, pace),
          });
        }
      } else if (updated.length > actualDaysCount) {
        updated.splice(actualDaysCount);
      }

      if (!customizeDayHours) {
        return updated.map((dh) => ({
          ...dh,
          startHour: globalStartHour,
          endHour: globalEndHour,
          targetLocationsCount: calculateTargetLocationsForPace(globalStartHour, globalEndHour, pace),
        }));
      }

      return updated.map((dh) => ({
        ...dh,
        targetLocationsCount: calculateTargetLocationsForPace(dh.startHour, dh.endHour, pace),
      }));
    });
  }, [actualDaysCount, globalStartHour, globalEndHour, customizeDayHours, pace]);

  const handleStyleClick = (styleId: string) => {
    setSelectedStyles((prev) => {
      if (prev.includes(styleId)) {
        const filtered = prev.filter((id) => id !== styleId);
        return filtered.length === 0 ? ["Genel"] : filtered;
      }
      if (prev.length === 1 && prev[0] === "Genel" && styleId !== "Genel") {
        return [styleId];
      }
      if (styleId === "Genel") {
        return ["Genel"];
      }
      return [...prev.filter((id) => id !== "Genel"), styleId];
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalStyles = isCustomStyleActive ? [customStyle] : selectedStyles;
    const styleDescription = isCustomStyleActive
      ? customStyle
      : finalStyles.map((style, idx) => `${idx + 1}. ${style}`).join(", ");

    onSubmit({
      ...inputs,
      travelStyle: styleDescription || "Genel",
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
      className="space-y-8 max-w-4xl mx-auto bg-white p-6 md:p-10 rounded-2xl border border-slate-200"
    >
      {/* Clean Editorial Header */}
      <div className="space-y-2 pb-6 border-b border-slate-100">
        <p className="text-xs font-medium text-slate-500">
          Kişisel Seyahat &amp; Günlük Rota Planlayıcısı
        </p>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900 text-balance">
          Seyahatini kendi tempona ve saatlerine göre planla
        </h1>
        <p className="text-slate-500 text-sm max-w-2xl leading-relaxed">
          Uçuş saatlerin, gece geç saatlere uzanan gün akışın, hız tercihin ve o tarihlerdeki güncel
          etkinliklerle tek ekranda yaşayan bir gezi planı oluştur.
        </p>
      </div>

      {/* Section 1: Destination & Accommodation */}
      <div className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Ülke */}
          <div ref={countryRef} className="space-y-1.5 relative">
            <label className="block text-xs font-semibold text-slate-700">Gidilecek Ülke</label>
            <div className="relative">
              <MapPin className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                required
                placeholder="Örn: İtalya, Macaristan, Japonya"
                className="w-full pl-10 pr-10 h-11 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white transition-all text-sm font-medium text-slate-900"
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
                aria-label="Ülke listesini aç"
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
                  {filteredCountries.length > 0 ? (
                    filteredCountries.map((cName) => {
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
                    })
                  ) : (
                    <div className="px-4 py-3 text-xs text-slate-500">
                      &ldquo;{inputs.country}&rdquo; serbest metin olarak kullanılabilir
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Şehirler */}
          <div ref={cityRef} className="space-y-1.5 relative">
            <label className="block text-xs font-semibold text-slate-700">Gezilecek Şehirler</label>
            <div className="relative">
              <Navigation className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                required
                placeholder={
                  matchedCountryKey
                    ? `Örn: ${countryCities.slice(0, 3).map((c) => c.name).join(", ")}`
                    : "Örn: Roma, Floransa"
                }
                className="w-full pl-10 pr-10 h-11 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white transition-all text-sm font-medium text-slate-900"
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
                aria-label="Şehir listesini aç"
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
                  {!matchedCountryKey ? (
                    <div className="px-4 py-3 text-xs text-slate-500">
                      Önce ülke seçebilir veya doğrudan şehir adını yazabilirsiniz.
                    </div>
                  ) : filteredCities.length > 0 ? (
                    <div className="p-1.5 space-y-0.5">
                      <div className="px-2.5 py-1 text-[11px] font-medium text-slate-400">
                        {matchedCountryKey} şehirleri (çoklu seçim)
                      </div>
                      {filteredCities.map((city) => {
                        const isSelected = activeCities.some(
                          (ac) => ac.toLowerCase() === city.name.toLowerCase()
                        );
                        return (
                          <button
                            key={city.name}
                            type="button"
                            onClick={() => toggleCity(city.name)}
                            className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium hover:bg-slate-50 flex items-center gap-2 text-slate-700"
                          >
                            <span
                              className={`w-4 h-4 rounded border flex items-center justify-center ${
                                isSelected
                                  ? "border-slate-900 bg-slate-900 text-white"
                                  : "border-slate-300 bg-white"
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                            <span>{city.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="px-4 py-3 text-xs text-slate-500">
                      &ldquo;{lastCitySegment}&rdquo; serbest metin olarak kullanılabilir
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* İlçe & Konaklama */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div ref={districtRef} className="space-y-1.5 relative">
            <label className="block text-xs font-semibold text-slate-700">
              İlçe / Semt <span className="text-slate-400 font-normal">(İsteğe bağlı)</span>
            </label>
            <div className="relative">
              <Compass className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder={
                  activeCities.length > 0 && availableDistricts.length > 0
                    ? `Örn: ${availableDistricts.slice(0, 3).join(", ")}`
                    : "Örn: Trastevere, Kadıköy, Shibuya"
                }
                className="w-full pl-10 pr-10 h-11 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white transition-all text-sm text-slate-900 font-medium"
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
                aria-label="İlçe listesini aç"
              >
                <ChevronDown
                  className={`w-5 h-5 transition-transform duration-150 ${isDistrictOpen ? "rotate-180" : ""}`}
                />
              </button>
            </div>

            <AnimatePresence>
              {isDistrictOpen && availableDistricts.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.14 }}
                  className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg max-h-60 overflow-y-auto z-30 p-1.5 space-y-0.5"
                >
                  {filteredDistricts.map((distName) => {
                    const isSelected = districts
                      .split(",")
                      .map((d) => d.trim().toLowerCase())
                      .includes(distName.toLowerCase());
                    return (
                      <button
                        key={distName}
                        type="button"
                        onClick={() => toggleDistrict(distName)}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium hover:bg-slate-50 flex items-center gap-2 text-slate-700"
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center ${
                            isSelected
                              ? "border-slate-900 bg-slate-900 text-white"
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
              Belirli semtler girersen rota özellikle o bölge içinde yoğunlaşır.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Konaklama Adresi / Otel <span className="text-slate-400 font-normal">(İsteğe bağlı)</span>
            </label>
            <div className="relative">
              <Hotel className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Örn: Hotel Artemide, Via Nazionale"
                className="w-full pl-10 pr-4 h-11 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white transition-all text-sm text-slate-900"
                value={inputs.accommodation}
                onChange={(e) => setInputs({ ...inputs, accommodation: e.target.value })}
              />
            </div>
            <p className="text-[11px] text-slate-400">
              Her günün ilk durağı konaklama lokasyonuna yakın noktadan başlatılır.
            </p>
          </div>
        </div>
      </div>

      {/* Section 2: Flight Dates & Scope */}
      <div className="pt-6 border-t border-slate-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Clock className="w-4 h-4 text-slate-500" />
            <span>Seyahat Tarihleri ve Uçuş Saatleri</span>
          </div>
          {calcSummary && (
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Toplam {calcSummary.totalHours} saat · Net keşif ~{calcSummary.availableHours} saat · {calcSummary.daysDiff} gün
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2 p-4 bg-slate-50 border border-slate-200/80 rounded-xl">
            <div className="text-xs font-semibold text-slate-700">Varış Tarihi &amp; İniş Saati</div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="date"
                required
                className="px-3 h-10 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 font-mono"
                value={inputs.arrivalDate}
                onChange={(e) => setInputs({ ...inputs, arrivalDate: e.target.value })}
              />
              <input
                type="time"
                required
                className="px-3 h-10 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 font-mono"
                value={inputs.arrivalTime}
                onChange={(e) => setInputs({ ...inputs, arrivalTime: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-2 p-4 bg-slate-50 border border-slate-200/80 rounded-xl">
            <div className="text-xs font-semibold text-slate-700">Dönüş Tarihi &amp; Biniş Saati</div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="date"
                required
                className="px-3 h-10 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 font-mono"
                value={inputs.departureDate}
                onChange={(e) => setInputs({ ...inputs, departureDate: e.target.value })}
              />
              <input
                type="time"
                required
                className="px-3 h-10 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 font-mono"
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
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Uçuş Saatlerine Göre Planla
            </button>
            <button
              type="button"
              onClick={() => setInputs({ ...inputs, planType: "days" })}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                inputs.planType === "days"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Gün Sayısını Kendim Seç
            </button>
          </div>

          {inputs.planType === "days" && (
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-slate-600">Planlanacak gün:</span>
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
                <span className="w-8 text-center text-sm font-bold font-mono text-slate-900 tabular-nums">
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

      {/* Section 3: Travel Pace (Tempo) */}
      <div className="pt-6 border-t border-slate-100 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Gauge className="w-4 h-4 text-slate-500" />
            <span>Gezi Temposu</span>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            Seçili tempo &amp; saatle günde ~{globalTargetStops} durak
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
                    ? "border-slate-900 bg-slate-900 text-white"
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
                      ? "border-slate-700 text-slate-300"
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

      {/* Section 4: Daily Active Hours with Overnight (Ertesi Gece 03:00-05:00) Support */}
      <div className="pt-6 border-t border-slate-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Moon className="w-4 h-4 text-slate-500" />
            <span>Günlük Başlangıç ve Gece Bitiş Saatleri</span>
          </div>
          <span className="text-xs font-mono text-slate-600 tabular-nums">
            {globalStartHour} → {formatExtendedHour(globalEndHour)} · {globalActiveHours} saat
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
                onClick={() => {
                  setGlobalStartHour(preset.start);
                  setGlobalEndHour(preset.end);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  isMatch
                    ? "bg-slate-900 border-slate-900 text-white"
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
            <label className="block text-xs font-semibold text-slate-700">Güne Başlangıç Saati</label>
            <select
              value={globalStartHour}
              onChange={(e) => handleGlobalStartChange(e.target.value)}
              className="w-full px-3 h-11 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 text-slate-900 font-mono"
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
              Günün Bitiş Saati (Gece 05:00&apos;e kadar)
            </label>
            <select
              value={globalEndHour}
              onChange={(e) => setGlobalEndHour(e.target.value)}
              className="w-full px-3 h-11 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 text-slate-900 font-mono"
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
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 leading-relaxed">
            <span className="font-semibold text-slate-900">Gece devamı aktif:</span>{" "}
            {globalStartHour} ile başlayıp {formatExtendedHour(globalEndHour)} bitişine kadar ileriye
            doğru ({globalActiveHours} saat) planlanır. Gece yarısından sonraki saatler bu günün
            devamı sayılır ve o saatlerde açık olan gerçek mekanlar önerilir.
          </div>
        )}

        <div>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              className="rounded border-slate-300 text-slate-900 focus:ring-slate-900 w-4 h-4"
              checked={customizeDayHours}
              onChange={(e) => setCustomizeDayHours(e.target.checked)}
            />
            <span className="text-xs font-medium text-slate-700">
              Her gün için başlangıç ve gece bitiş saatini ayrı ayarla
            </span>
          </label>
        </div>

        {customizeDayHours && (
          <div className="space-y-2.5 pt-2 max-h-72 overflow-y-auto pr-1">
            {dayHours.map((dh, index) => {
              const validEnds = getValidEndHourOptions(dh.startHour);
              const hrs = calculateActiveHours(dh.startHour, dh.endHour);
              return (
                <div
                  key={dh.dayNumber}
                  className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-xl gap-2.5"
                >
                  <span className="text-xs font-bold text-slate-900 min-w-[60px]">
                    Gün {dh.dayNumber}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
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
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {hrs} saat · ~{dh.targetLocationsCount} durak
                  </span>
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
            <label className="block text-sm font-semibold text-slate-900">Tatil Konsepti</label>
            <p className="text-xs text-slate-500 mt-0.5">
              Öncelik sırasına göre birden fazla seçebilirsin; gün içinde istediğin an planı esnetebilirsin.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsCustomStyleActive(!isCustomStyleActive)}
            className="text-xs text-slate-900 underline font-semibold hover:text-slate-600"
          >
            {isCustomStyleActive ? "Hazır Seçeneklere Dön" : "Özel Konsept Yaz"}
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
                      ? "border-slate-900 bg-slate-50"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-xs text-slate-900">{style.label}</span>
                    {isSelected && (
                      <span className="text-[11px] font-mono font-bold text-slate-900 tabular-nums">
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
              placeholder="Örn: Bağımsız kitapçılar, vintage pazarları, mimari ve yerel sokak yemekleri"
              className="w-full px-4 h-11 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white transition-all text-sm font-medium text-slate-900"
              value={customStyle}
              onChange={(e) => setCustomStyle(e.target.value)}
            />
            <p className="text-xs text-slate-400">
              Rota yazdığın temaya ve seçtiğin tempoya göre şekillenir.
            </p>
          </div>
        )}
      </div>

      {/* Submit */}
      <div className="pt-6 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          O tarihlerdeki güncel etkinlikler ve yerel ulaşım ipuçları otomatik taranır.
        </p>
        <button
          type="submit"
          disabled={isLoading}
          className="w-full sm:w-auto px-7 py-3 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
        >
          {isLoading ? (
            <>
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              <span>Rota ve Etkinlikler Hazırlanıyor...</span>
            </>
          ) : (
            <>
              <span>Rotamı Oluştur</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>
    </form>
  );
}
