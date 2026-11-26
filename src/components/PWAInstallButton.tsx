import React, { useEffect, useState } from "react";
import { Smartphone, Download, X, Copy, Check, Share2 } from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isSamsungBrowser, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowGuide(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showGuide]);

  if (isInstalled) {
    return null;
  }

  const handlePrimaryClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Clipboard API unavailable (e.g. non-secure context or denied permission)
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handlePrimaryClick}
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200/90 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
        title="Install Trip Planner on your phone"
      >
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 text-emerald-600" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 text-slate-500" />
        )}
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">Install</span>
      </button>

      {showGuide && (
        <div
          onClick={() => setShowGuide(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Trip Planner"
                  className="w-11 h-11 rounded-xl border border-slate-200 shrink-0"
                />
                <div>
                  <h3 className="text-base font-bold text-slate-950 font-display">
                    Install on Your Phone
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Add to your home screen for a full-screen mobile experience.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInstallable && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await install();
                  if (ok) setShowGuide(false);
                }}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                <span>Install with One Tap</span>
              </button>
            )}

            {isIOS ? (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-xs text-slate-700">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Share2 className="w-3.5 h-3.5 text-slate-700" />
                  <span>iPhone / iPad (Safari)</span>
                </div>
                <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                  <li>
                    Tap the <strong>Share</strong> icon in the bottom toolbar.
                  </li>
                  <li>
                    Scroll down and select <strong>Add to Home Screen</strong>.
                  </li>
                  <li>
                    Tap <strong>Add</strong> in the top-right corner to finish.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3">
                <div
                  className={`rounded-xl border p-4 space-y-2 text-xs text-slate-700 ${
                    !isSamsungBrowser
                      ? "bg-slate-50 border-slate-300"
                      : "bg-white border-slate-200"
                  }`}
                >
                  <div className="font-bold text-slate-900">
                    Android / Samsung — Google Chrome
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                    <li>
                      Open this page in <strong>Chrome</strong> on your phone.
                    </li>
                    <li>
                      Tap the <strong>⋮ (More)</strong> menu in the top-right corner.
                    </li>
                    <li>
                      Select <strong>Install app</strong> or <strong>Add to Home screen</strong>, then tap <strong>Install</strong>.
                    </li>
                  </ol>
                </div>

                <div
                  className={`rounded-xl border p-4 space-y-2 text-xs text-slate-700 ${
                    isSamsungBrowser
                      ? "bg-slate-50 border-slate-300"
                      : "bg-white border-slate-200"
                  }`}
                >
                  <div className="font-bold text-slate-900">
                    Samsung Internet Browser
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                    <li>
                      Tap the <strong>Download (↓)</strong> icon in the address bar or the <strong>☰ Menu</strong> button at the bottom-right.
                    </li>
                    <li>
                      Choose <strong>Add page to</strong> → <strong>Home screen</strong>.
                    </li>
                    <li>
                      The app icon will be added directly to your home screen.
                    </li>
                  </ol>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                On desktop? Copy the link to open it on your phone:
              </span>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
