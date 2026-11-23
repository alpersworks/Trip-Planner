import React, { useState } from "react";
import { Smartphone, Download, X, Copy, Check, Share2 } from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isSamsungBrowser, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Already running as an installed app on phone home screen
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

  const handleCopyUrl = () => {
    const url = window.location.href;
    navigator.clipboard.writeText(url);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  return (
    <>
      <button
        type="button"
        onClick={handlePrimaryClick}
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 transition-colors whitespace-nowrap shrink-0"
        title="Samsung / Android telefonuna uygulama olarak kur"
      >
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 text-emerald-600" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 text-slate-600" />
        )}
        <span className="hidden sm:inline">Telefona Kur</span>
        <span className="sm:hidden">Kur</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Tatil Planlayıcısı"
                  className="w-11 h-11 rounded-xl border border-slate-200 shrink-0"
                />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Telefonuna Uygulama Olarak Kur
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ana ekranına ekle, tam ekran uygulama gibi kullan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
                aria-label="Kapat"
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
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                <span>Tek Dokunuşla Yükle</span>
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
                    Alt çubuktaki <strong>Paylaş</strong> simgesine dokun.
                  </li>
                  <li>
                    Aşağı kaydır ve <strong>Ana Ekrana Ekle</strong> seçeneğine dokun.
                  </li>
                  <li>
                    Sağ üstten <strong>Ekle</strong> diyerek tamamla.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Samsung / Android Chrome */}
                <div
                  className={`rounded-xl border p-4 space-y-2 text-xs text-slate-700 ${
                    !isSamsungBrowser
                      ? "bg-slate-50 border-slate-300"
                      : "bg-white border-slate-200"
                  }`}
                >
                  <div className="font-bold text-slate-900">
                    Samsung / Android — Google Chrome
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                    <li>
                      Bu sayfayı Samsung telefonunda <strong>Chrome</strong> ile aç.
                    </li>
                    <li>
                      Sağ üstteki <strong>⋮ (Üç Nokta)</strong> menüsüne dokun.
                    </li>
                    <li>
                      <strong>Uygulamayı yükle</strong> veya <strong>Ana ekrana ekle</strong> seçeneğine basıp <strong>Yükle</strong> de.
                    </li>
                  </ol>
                </div>

                {/* Samsung Internet Browser */}
                <div
                  className={`rounded-xl border p-4 space-y-2 text-xs text-slate-700 ${
                    isSamsungBrowser
                      ? "bg-slate-50 border-slate-300"
                      : "bg-white border-slate-200"
                  }`}
                >
                  <div className="font-bold text-slate-900">
                    Samsung Internet Tarayıcısı
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                    <li>
                      Adres çubuğundaki <strong>İndir (↓)</strong> simgesine veya sağ alttaki <strong>☰ Menü</strong> butonuna dokun.
                    </li>
                    <li>
                      <strong>Sayfayı şuraya ekle</strong> → <strong>Ana ekran</strong> seçeneğini seç.
                    </li>
                    <li>
                      Uygulama ikonu doğrudan Samsung ana ekranına eklenecektir.
                    </li>
                  </ol>
                </div>
              </div>
            )}

            {/* Quick copy link to send from PC to Samsung phone */}
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                Bilgisayardaysan linki kopyalayıp telefonuna gönder:
              </span>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Kopyalandı</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Linki Kopyala</span>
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
