import React, { useEffect, useState } from "react";
import { LocationDetails, PlaceGuideData } from "../types";
import {
  X,
  Loader2,
  Clock,
  Wallet,
  Train,
  Utensils,
  Sun,
  ExternalLink,
  MapPin,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { motion } from "motion/react";

interface PlaceGuideModalProps {
  location: LocationDetails;
  city?: string;
  country?: string;
  arrivalDate?: string;
  onClose: () => void;
}

export default function PlaceGuideModal({
  location,
  city,
  country,
  arrivalDate,
  onClose,
}: PlaceGuideModalProps) {
  const [guide, setGuide] = useState<PlaceGuideData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "unset";
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    fetch("/api/place-guide", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ location, city, country, arrivalDate }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Rehber bilgisi alınamadı.");
        return data as PlaceGuideData;
      })
      .then((data) => {
        if (!cancelled) {
          setGuide(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message || "Mekan rehberi yüklenemedi.");
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [location, city, country, arrivalDate]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/55 backdrop-blur-xs"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 10 }}
        transition={{ duration: 0.18 }}
        className="relative w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden z-10"
      >
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-slate-100 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-mono text-slate-500 tabular-nums">
              {location.suggestedTime} · {location.duration}
            </div>
            <h3 className="text-lg font-bold text-slate-900 mt-1">{location.name}</h3>
            {location.address && (
              <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{location.address}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 animate-spin text-slate-900" />
              <p className="text-xs font-medium">
                Güncel çalışma saatleri, fiyatlar, ulaşım ve dış kaynaklar derleniyor...
              </p>
            </div>
          ) : error ? (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : guide ? (
            <>
              <p className="text-sm text-slate-700 leading-relaxed">{guide.summary}</p>

              {/* Key Practical Facts Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    <span>Çalışma Saatleri</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{guide.openingHours}</p>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <Wallet className="w-3.5 h-3.5 text-slate-500" />
                    <span>Giriş / Bütçe Tahmini</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{guide.estimatedCost}</p>
                </div>

                {guide.gettingThere && (
                  <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <Train className="w-3.5 h-3.5 text-slate-500" />
                      <span>Nasıl Gidilir?</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{guide.gettingThere}</p>
                  </div>
                )}

                {guide.bestTimeToVisit && (
                  <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <Sun className="w-3.5 h-3.5 text-slate-500" />
                      <span>En İyi Zaman &amp; İpucu</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{guide.bestTimeToVisit}</p>
                  </div>
                )}
              </div>

              {/* Highlights */}
              {guide.highlights.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-900">Burada Neleri Kaçırmamalısın?</h4>
                  <ul className="space-y-1.5">
                    {guide.highlights.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs text-slate-700 leading-relaxed">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Food / Drink Tips */}
              {guide.foodOrDrinkTips && (
                <div className="p-3.5 bg-amber-50/60 border border-amber-200/70 rounded-xl space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                    <Utensils className="w-3.5 h-3.5 text-amber-700" />
                    <span>Yakında Ne Yenir / Ne İçilir?</span>
                  </div>
                  <p className="text-xs text-amber-950/85 leading-relaxed">{guide.foodOrDrinkTips}</p>
                </div>
              )}

              {/* Verified External Sources */}
              {guide.sources.length > 0 && (
                <div className="pt-4 border-t border-slate-100 space-y-2">
                  <h4 className="text-xs font-bold text-slate-900">Dış Kaynaklar &amp; Resmi Bağlantılar</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {guide.sources.map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-200/80 rounded-xl flex items-center justify-between gap-2 text-xs text-slate-700 transition-colors"
                      >
                        <span className="truncate font-medium">{src.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </motion.div>
    </div>
  );
}
