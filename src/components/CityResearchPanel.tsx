import React, { useState } from "react";
import { DestinationInsights, PlanInputs, ResearchAnswer, UpcomingEvent } from "../types";
import {
  Calendar,
  MapPin,
  ExternalLink,
  Search,
  Loader2,
  Train,
  CloudSun,
  Info,
  AlertCircle,
  Plus,
} from "lucide-react";

interface CityResearchPanelProps {
  insights?: DestinationInsights;
  inputs: PlanInputs;
  onAddEventToDay?: (event: UpcomingEvent) => void;
}

const SUGGESTED_QUESTIONS = [
  "Havalimanından şehir merkezine en hızlı ve ekonomik ulaşım nasıl?",
  "Toplu taşıma kartı ve müze geçiş kartı nereden alınır?",
  "Bu tarihlerde öne çıkan konser, sergi ve gece etkinlikleri neler?",
  "Yerel halkın tercih ettiği sokak lezzetleri ve tatlıcılar nereler?",
];

export default function CityResearchPanel({
  insights,
  inputs,
  onAddEventToDay,
}: CityResearchPanelProps) {
  const [query, setQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ResearchAnswer[]>([]);

  const runSearch = async (text: string) => {
    const clean = text.trim();
    if (!clean || isSearching) return;

    setIsSearching(true);
    setError(null);

    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: clean,
          city: inputs.cities,
          country: inputs.country,
          arrivalDate: inputs.arrivalDate,
          departureDate: inputs.departureDate,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Araştırma yapılamadı.");
      }
      setHistory((prev) => [data as ResearchAnswer, ...prev]);
      setQuery("");
    } catch (err: any) {
      setError(err.message || "Araştırma sırasında bir hata oluştu.");
    } finally {
      setIsSearching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(query);
  };

  return (
    <div className="space-y-6">
      {/* In-App Web Research Box (Replaces leaving for Google Search) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            {inputs.cities} Hakkında Doğrudan Araştır
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Başka bir sekmede arama yapmadan ulaşım, bilet, açık saatler, mekan veya etkinlik sorabilir; dış kaynak bağlantılarını doğrudan buradan inceleyebilirsin.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={isSearching}
              placeholder={`${inputs.cities} hakkında merak ettiğin herhangi bir şeyi sor...`}
              className="w-full h-11 pl-10 pr-4 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching || !query.trim()}
            className="h-11 px-5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {isSearching ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Aranıyor...</span>
              </>
            ) : (
              <span>Araştır</span>
            )}
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={isSearching}
              onClick={() => runSearch(q)}
              className="px-2.5 py-1.5 text-[11px] font-medium text-slate-600 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/80 rounded-lg transition-colors text-left"
            >
              {q}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Research Results History */}
        {history.length > 0 && (
          <div className="space-y-4 pt-3 border-t border-slate-100">
            {history.map((item, idx) => (
              <div
                key={`${item.query}-${idx}`}
                className="p-4 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2.5"
              >
                <div className="text-xs font-bold text-slate-900">{item.query}</div>
                <p className="text-xs text-slate-700 leading-relaxed">{item.answer}</p>
                {item.bulletPoints.length > 0 && (
                  <ul className="space-y-1 pl-4 list-disc text-xs text-slate-700">
                    {item.bulletPoints.map((bp, bIdx) => (
                      <li key={bIdx} className="leading-relaxed">
                        {bp}
                      </li>
                    ))}
                  </ul>
                )}
                {item.sources.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                    <span className="font-semibold text-slate-600">Dış Kaynaklar:</span>
                    {item.sources.map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-950 underline underline-offset-2"
                      >
                        <span className="max-w-[180px] truncate">{src.title}</span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Upcoming Events for Travel Dates */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Tarihlerinize Denk Gelen Yaklaşan Etkinlikler
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              {inputs.arrivalDate} – {inputs.departureDate} · {inputs.cities}
            </p>
          </div>
        </div>

        {insights?.events && insights.events.length > 0 ? (
          <div className="divide-y divide-slate-100">
            {insights.events.map((ev, idx) => (
              <div
                key={`${ev.name}-${idx}`}
                className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">{ev.category}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {ev.dateRange}
                    </span>
                    {ev.venue && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {ev.venue}
                        </span>
                      </>
                    )}
                  </div>
                  <h4 className="text-sm font-bold text-slate-900">{ev.name}</h4>
                  <p className="text-xs text-slate-600 leading-relaxed">{ev.description}</p>
                </div>

                {onAddEventToDay && (
                  <button
                    type="button"
                    onClick={() => onAddEventToDay(ev)}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap self-start"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Güne Ekle</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Bu tarih aralığı için otomatik etkinlik taramasında özel bir etkinlik listelenmedi. Yukarıdaki araştırma kutusundan konser, sergi veya tiyatro takvimini anlık sorgulayabilirsin.
          </p>
        )}
      </div>

      {/* Transport, Season & Local Practical Notes + External Sources */}
      {insights && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900">Yerel Rehber ve Dış Kaynaklar</h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {insights.transportSummary && (
              <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Train className="w-3.5 h-3.5 text-slate-500" />
                  <span>Ulaşım Özeti</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{insights.transportSummary}</p>
              </div>
            )}

            {insights.weatherOrSeasonNote && (
              <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <CloudSun className="w-3.5 h-3.5 text-slate-500" />
                  <span>Mevsim &amp; Hava Notu</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{insights.weatherOrSeasonNote}</p>
              </div>
            )}
          </div>

          {insights.localTips.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Info className="w-3.5 h-3.5 text-slate-500" />
                <span>Pratik Yerel İpuçları</span>
              </div>
              <ul className="space-y-1.5 pl-4 list-disc text-xs text-slate-600">
                {insights.localTips.map((tip, i) => (
                  <li key={i} className="leading-relaxed">
                    {tip}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {insights.sources.length > 0 && (
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <div className="text-xs font-semibold text-slate-800">
                Faydalanılan Dış Kaynaklar ({insights.sources.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {insights.sources.map((src) => (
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
        </div>
      )}
    </div>
  );
}
