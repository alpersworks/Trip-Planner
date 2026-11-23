import React, { useEffect } from "react";
import { Star, X, ExternalLink, Heart } from "lucide-react";
import { motion } from "motion/react";

export const GITHUB_REPO_URL = "https://github.com/alpersworks/Trip-Planner";
export const GITHUB_STAR_DISMISSED_KEY = "trip_planner_gh_star_dismissed_v1";

interface GitHubStarModalProps {
  onClose: () => void;
  onDismissForever: () => void;
}

export default function GitHubStarModal({
  onClose,
  onDismissForever,
}: GitHubStarModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleStarClick = () => {
    onDismissForever();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gh-star-modal-title"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/50 backdrop-blur-xs"
      />

      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.97 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
        className="relative z-10 w-full max-w-md rounded-2xl bg-white border border-slate-200/90 shadow-2xl overflow-hidden"
      >
        <div className="p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="w-11 h-11 rounded-xl bg-slate-950 text-white flex items-center justify-center shrink-0">
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                className="w-5 h-5"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  clipRule="evenodd"
                  d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                />
              </svg>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2">
            <h3
              id="gh-star-modal-title"
              className="text-lg font-bold text-slate-950 font-display leading-snug"
            >
              Enjoying your custom route?
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Trip Planner is a free, non-commercial open-source project built by{" "}
              <span className="font-semibold text-slate-900">Alper&apos;s Works</span>. If this
              itinerary saved you planning time, consider leaving a star on GitHub — it really
              helps others discover the project!
            </p>
          </div>

          <div className="space-y-2.5 pt-1">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleStarClick}
              className="w-full py-3 px-4 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-xs"
            >
              <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
              <span>Star on GitHub</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-70" />
            </a>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2 px-3 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                Maybe later
              </button>
              <button
                type="button"
                onClick={onDismissForever}
                className="flex-1 py-2 px-3 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              >
                Don&apos;t show again
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <Heart className="w-3 h-3 text-emerald-600" />
            <span>100% Free &amp; Open Source · github.com/alpersworks/Trip-Planner</span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
