import React, { useState, useEffect } from "react";
import {
  DayPlan,
  PlanInputs,
  LocationDetails,
  DayModificationResponse,
  ExternalSource,
} from "../types";
import { postJson } from "../utils/apiClient";
import {
  Send,
  Loader2,
  RotateCcw,
  Plus,
  ExternalLink,
  MapPin,
  Clock,
  Check,
  AlertCircle,
} from "lucide-react";

interface DayPromptBarProps {
  day: DayPlan;
  inputs: PlanInputs;
  onApplyUpdatedLocations: (dayNumber: number, newLocations: LocationDetails[]) => void;
  onAddSuggestedSpot: (dayNumber: number, spot: LocationDetails) => void;
  onUndoLastChange: (dayNumber: number) => void;
  canUndo: boolean;
}

const QUICK_PROMPTS = [
  "I'm tired, suggest a quiet coffee shop along this route",
  "Add a romantic viewpoint and dinner spot to this day",
  "Fit an indie cinema or live show into this schedule",
  "Squeeze in a famous gelato or local street food stop",
  "Add a lively late-night bar or lounge at the end",
];

export default function DayPromptBar({
  day,
  inputs,
  onApplyUpdatedLocations,
  onAddSuggestedSpot,
  onUndoLastChange,
  canUndo,
}: DayPromptBarProps) {
  const [promptText, setPromptText] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [lastNote, setLastNote] = useState<string | null>(null);
  const [suggestedSpots, setSuggestedSpots] = useState<LocationDetails[]>([]);
  const [sources, setSources] = useState<ExternalSource[]>([]);
  const [addedSpotNames, setAddedSpotNames] = useState<Set<string>>(new Set());

  useEffect(() => {
    setError(null);
    setLastFailedPrompt(null);
    setLastNote(null);
    setSuggestedSpots([]);
    setSources([]);
  }, [day.dayNumber]);

  const submitPrompt = async (textToRun: string) => {
    const trimmed = textToRun.trim();
    if (!trimmed || isSubmitting) return;

    setIsSubmitting(true);
    setError(null);
    setLastFailedPrompt(null);
    setLastNote(null);
    setSuggestedSpots([]);
    setSources([]);

    try {
      const result = await postJson<DayModificationResponse>(
        "/api/modify-day",
        {
          day,
          userRequest: trimmed,
          inputs,
          pace: inputs.pace || "orta",
        },
        "Unable to update this day's schedule."
      );
      setLastNote(result.assistantNote);
      setSources(result.sources || []);

      if (result.mode === "updated" && result.updatedLocations && result.updatedLocations.length > 0) {
        onApplyUpdatedLocations(day.dayNumber, result.updatedLocations);
      } else if (result.suggestedSpots && result.suggestedSpots.length > 0) {
        setSuggestedSpots(result.suggestedSpots);
        setAddedSpotNames(new Set());
      }

      setPromptText("");
    } catch (err: any) {
      setError(err.message || "Something went wrong while processing your request.");
      setLastFailedPrompt(trimmed);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitPrompt(promptText);
  };

  const handleAddSpot = (spot: LocationDetails) => {
    onAddSuggestedSpot(day.dayNumber, spot);
    setAddedSpotNames((prev) => new Set(prev).add(spot.name));
  };

  return (
    <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-950 font-display">
            Customize Day {day.dayNumber} or Ask for Ideas
          </h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Swap stops, add spontaneous breaks, or tailor this day to your mood without losing your overall plan.
          </p>
        </div>

        {canUndo && (
          <button
            type="button"
            onClick={() => onUndoLastChange(day.dayNumber)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Undo Last Change</span>
          </button>
        )}
      </div>

      <form onSubmit={handleFormSubmit} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
          disabled={isSubmitting}
          placeholder="e.g., Add a cinema stop / Suggest a quiet café nearby / Make the evening more romantic..."
          className="flex-1 h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 transition-colors"
        />
        <button
          type="submit"
          disabled={isSubmitting || !promptText.trim()}
          className="h-11 px-4 bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Updating...</span>
            </>
          ) : (
            <>
              <Send className="w-3.5 h-3.5" />
              <span>Apply / Suggest</span>
            </>
          )}
        </button>
      </form>

      <div className="flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={isSubmitting}
            onClick={() => submitPrompt(q)}
            className="px-2.5 py-1.5 text-[11px] font-medium text-slate-600 bg-slate-50 hover:bg-slate-100 hover:text-slate-950 border border-slate-200/80 rounded-lg transition-colors text-left"
          >
            {q}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          {lastFailedPrompt && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => submitPrompt(lastFailedPrompt)}
              className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
            >
              Try Again
            </button>
          )}
        </div>
      )}

      {lastNote && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
          <p className="text-xs text-slate-800 leading-relaxed font-medium">{lastNote}</p>

          {suggestedSpots.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-200/70">
              <div className="text-[11px] font-semibold text-slate-500">
                Matching suggestions along this route (add with one click):
              </div>
              <div className="space-y-2">
                {suggestedSpots.map((spot, idx) => {
                  const isAdded = addedSpotNames.has(spot.name);
                  return (
                    <div
                      key={`${spot.name}-${idx}`}
                      className="p-3 bg-white border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {spot.suggestedTime}
                          </span>
                          <span>·</span>
                          <span>{spot.duration}</span>
                          {spot.transportFromPrev && (
                            <>
                              <span>·</span>
                              <span className="font-sans">{spot.transportFromPrev}</span>
                            </>
                          )}
                        </div>
                        <h5 className="text-xs font-bold text-slate-950">{spot.name}</h5>
                        <p className="text-xs text-slate-600 leading-relaxed">{spot.description}</p>
                        {spot.address && (
                          <p className="text-[11px] text-slate-400 flex items-center gap-1">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate">{spot.address}</span>
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={isAdded}
                        onClick={() => handleAddSpot(spot)}
                        className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap transition-colors ${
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
                            <span>Add to Day</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {sources.length > 0 && (
            <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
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
      )}
    </div>
  );
}
