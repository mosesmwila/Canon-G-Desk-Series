import React, { useState, useEffect, useCallback } from "react";
import {
  FolderOpen,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Save,
  Sliders,
  Terminal,
  Info,
  Folder,
  Loader2,
} from "lucide-react";
import { SettingsApp } from "../../bindings/changeme";
import type {
  Settings,
  Diagnostics,
} from "../../bindings/changeme/internal/settings";

interface SettingsViewProps {
  settings: Settings | null;
  onSettingsUpdated: (updated: Settings) => void;
}

function previewFilename(template: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate()
  )}`;
  const timeStr = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(
    now.getSeconds()
  )}`;

  const cleaned = (template || "Scan_{date}_{time}")
    .replace(/\{date\}/gi, dateStr)
    .replace(/\{time\}/gi, timeStr)
    .replace(/\{page\}/gi, "001")
    .replace(/[/\\:*?"<>|]/g, "-");

  return cleaned.endsWith(".pdf") ? cleaned : `${cleaned}.pdf`;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onSettingsUpdated,
}) => {
  const [draft, setDraft] = useState<Settings | null>(settings);
  const [diag, setDiag] = useState<Diagnostics | null>(null);
  const [isLoadingDiag, setIsLoadingDiag] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setDraft(settings);
    } else {
      SettingsApp.GetSettings()
        .then((loaded) => {
          if (loaded) {
            setDraft(loaded);
            onSettingsUpdated(loaded);
          }
        })
        .catch(console.error);
    }
  }, [settings, onSettingsUpdated]);

  const loadDiagnostics = useCallback(async () => {
    setIsLoadingDiag(true);
    try {
      const res = await SettingsApp.GetDiagnostics();
      if (res) setDiag(res);
    } catch (err) {
      console.error("Failed to load diagnostics:", err);
    } finally {
      setIsLoadingDiag(false);
    }
  }, []);

  useEffect(() => {
    loadDiagnostics();
  }, [loadDiagnostics]);

  const updateDraft = (patch: Partial<Settings>) => {
    setSavedToast(null);
    setErrorMsg(null);
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const handlePickFolder = async () => {
    try {
      const folder = await SettingsApp.PickOutputFolderDialog();
      if (folder) {
        updateDraft({ outputFolder: folder });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    }
  };

  const handleRevealFolder = async () => {
    if (!draft?.outputFolder) return;
    try {
      await SettingsApp.RevealFolderInFinder(draft.outputFolder);
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    }
  };

  const handleSave = async () => {
    if (!draft || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    setSavedToast(null);
    try {
      const saved = await SettingsApp.SaveSettings(draft);
      if (saved) {
        setDraft(saved);
        onSettingsUpdated(saved);
        setSavedToast("Settings saved");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || String(err) || "Failed to save settings.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    setSavedToast(null);
    try {
      const reset = await SettingsApp.ResetSettings();
      if (reset) {
        setDraft(reset);
        onSettingsUpdated(reset);
        setSavedToast("Restored default settings");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#f5f5f7]">
      {/* Top Toolbar */}
      <header className="wails-drag h-12 shrink-0 px-6 border-b border-black/[0.06] bg-white/75 backdrop-blur-xl flex items-center justify-between gap-4">
        <h1 className="text-[14px] font-semibold text-zinc-900">Settings</h1>

        <div className="wails-nodrag flex items-center gap-2">
          {savedToast && (
            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2.5 py-1 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {savedToast}
            </span>
          )}
          <button
            type="button"
            disabled={isSaving || !draft}
            onClick={handleReset}
            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.1] text-[12px] font-medium text-zinc-600 transition-colors flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Defaults
          </button>
          <button
            type="button"
            disabled={isSaving || !draft}
            onClick={handleSave}
            className="px-3.5 py-1.5 rounded-lg bg-[#007AFF] hover:bg-[#0066D6] disabled:bg-zinc-300 text-white text-[12px] font-medium shadow-2xs transition-colors flex items-center gap-1.5"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            Save Settings
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-7">
        <div className="max-w-3xl mx-auto space-y-6">
          {errorMsg && (
            <div className="rounded-xl bg-red-50 border border-red-200/80 px-3.5 py-2.5 text-[12px] text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {draft && (
            <>
              {/* 1. Output & Naming */}
              <section className="rounded-2xl bg-white border border-black/[0.07] shadow-xs p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Folder className="w-4 h-4 text-[#007AFF]" />
                  <h2 className="text-[14px] font-semibold text-zinc-900">
                    Output &amp; Naming
                  </h2>
                </div>

                {/* Output Folder */}
                <div className="space-y-1.5">
                  <label className="block text-[11.5px] font-medium text-zinc-600">
                    Default Output Folder
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={draft.outputFolder}
                      onChange={(e) =>
                        updateDraft({ outputFolder: e.target.value })
                      }
                      className="flex-1 rounded-lg bg-[#f5f5f7] border border-black/[0.1] px-3 py-1.5 text-[12.5px] font-mono text-zinc-800 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
                    />
                    <button
                      type="button"
                      onClick={handlePickFolder}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.12] text-[12px] font-medium text-zinc-700 transition-colors"
                    >
                      Choose...
                    </button>
                    <button
                      type="button"
                      onClick={handleRevealFolder}
                      className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.12] text-[12px] font-medium text-zinc-700 transition-colors flex items-center gap-1"
                      title="Reveal in Finder"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Finder
                    </button>
                  </div>
                </div>

                {/* Filename Template */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11.5px] font-medium text-zinc-600">
                      Filename Template
                    </label>
                    <span className="text-[11px] text-zinc-400">
                      Tokens: <code className="text-zinc-600">{"{date}"}</code>,{" "}
                      <code className="text-zinc-600">{"{time}"}</code>,{" "}
                      <code className="text-zinc-600">{"{page}"}</code>
                    </span>
                  </div>
                  <input
                    type="text"
                    value={draft.filenameTemplate}
                    onChange={(e) =>
                      updateDraft({ filenameTemplate: e.target.value })
                    }
                    placeholder="Scan_{date}_{time}"
                    className="w-full rounded-lg bg-white border border-black/[0.12] px-3 py-1.5 text-[13px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
                  />
                  <div className="text-[11.5px] text-zinc-500">
                    Live preview:{" "}
                    <span className="font-mono font-medium text-zinc-800 bg-zinc-100 px-1.5 py-0.5 rounded">
                      {previewFilename(draft.filenameTemplate)}
                    </span>
                  </div>
                </div>
              </section>

              {/* 2. Scan, PDF & Enhancement Defaults */}
              <section className="rounded-2xl bg-white border border-black/[0.07] shadow-xs p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[#007AFF]" />
                  <h2 className="text-[14px] font-semibold text-zinc-900">
                    Scan &amp; Export Defaults
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Default Scan Mode */}
                  <div className="space-y-1.5">
                    <label className="block text-[11.5px] font-medium text-zinc-600">
                      Default Scan Mode
                    </label>
                    <select
                      value={draft.defaultScanMode}
                      onChange={(e) =>
                        updateDraft({ defaultScanMode: e.target.value })
                      }
                      className="w-full rounded-lg bg-white border border-black/[0.12] px-3 py-1.5 text-[12.5px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
                    >
                      <option value="single">Single Page</option>
                      <option value="multi">Multi-Page (Batch)</option>
                    </select>
                  </div>

                  {/* Color Mode */}
                  <div className="space-y-1.5">
                    <label className="block text-[11.5px] font-medium text-zinc-600">
                      Default Color Mode
                    </label>
                    <select
                      value={draft.defaultColorMode}
                      onChange={(e) =>
                        updateDraft({ defaultColorMode: e.target.value })
                      }
                      className="w-full rounded-lg bg-white border border-black/[0.12] px-3 py-1.5 text-[12.5px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
                    >
                      <option value="Color">Color</option>
                      <option value="Gray">Gray</option>
                      <option value="Lineart">Lineart</option>
                    </select>
                  </div>

                  {/* Resolution */}
                  <div className="space-y-1.5">
                    <label className="block text-[11.5px] font-medium text-zinc-600">
                      Default Resolution
                    </label>
                    <select
                      value={draft.defaultResolution}
                      onChange={(e) =>
                        updateDraft({
                          defaultResolution: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg bg-white border border-black/[0.12] px-3 py-1.5 text-[12.5px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
                    >
                      <option value={75}>75 DPI (Fast Draft)</option>
                      <option value={150}>150 DPI (Standard)</option>
                      <option value={300}>300 DPI (Recommended)</option>
                      <option value={600}>600 DPI (High Detail)</option>
                    </select>
                  </div>

                  {/* Paper Size */}
                  <div className="space-y-1.5">
                    <label className="block text-[11.5px] font-medium text-zinc-600">
                      Default Paper Size
                    </label>
                    <select
                      value={draft.defaultPaperSize}
                      onChange={(e) =>
                        updateDraft({ defaultPaperSize: e.target.value })
                      }
                      className="w-full rounded-lg bg-white border border-black/[0.12] px-3 py-1.5 text-[12.5px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
                    >
                      <option value="A4">A4 (210 × 297 mm)</option>
                      <option value="Letter">Letter (215.9 × 279.4 mm)</option>
                      <option value="Full Flatbed">
                        Full Flatbed (216 × 297 mm)
                      </option>
                    </select>
                  </div>

                  {/* PDF Compression */}
                  <div className="space-y-1.5">
                    <label className="block text-[11.5px] font-medium text-zinc-600">
                      Default PDF Compression
                    </label>
                    <select
                      value={draft.defaultCompression}
                      onChange={(e) =>
                        updateDraft({ defaultCompression: e.target.value })
                      }
                      className="w-full rounded-lg bg-white border border-black/[0.12] px-3 py-1.5 text-[12.5px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
                    >
                      <option value="email">Email-Friendly (~150 DPI, Q74)</option>
                      <option value="balanced">Balanced (~200 DPI, Q82)</option>
                      <option value="archival">Archival (300+ DPI, Q92)</option>
                    </select>
                  </div>

                  {/* Enhancement Preset */}
                  <div className="space-y-1.5">
                    <label className="block text-[11.5px] font-medium text-zinc-600">
                      Default Enhancement Preset
                    </label>
                    <select
                      value={draft.defaultEnhancement}
                      onChange={(e) =>
                        updateDraft({ defaultEnhancement: e.target.value })
                      }
                      className="w-full rounded-lg bg-white border border-black/[0.12] px-3 py-1.5 text-[12.5px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
                    >
                      <option value="original">Original</option>
                      <option value="clean_document">Clean Document</option>
                      <option value="enhanced_colour">Enhanced Colour</option>
                    </select>
                  </div>
                </div>
              </section>
            </>
          )}

          {/* 3. System Diagnostics (Read-Only) */}
          <section className="rounded-2xl bg-white border border-black/[0.07] shadow-xs p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-zinc-600" />
                <h2 className="text-[14px] font-semibold text-zinc-900">
                  System Diagnostics
                </h2>
                <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-500">
                  Read-Only
                </span>
              </div>
              <button
                type="button"
                onClick={loadDiagnostics}
                disabled={isLoadingDiag}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#007AFF] hover:text-[#0055B8]"
              >
                <RefreshCw
                  className={`w-3 h-3 ${isLoadingDiag ? "animate-spin" : ""}`}
                />
                Re-check
              </button>
            </div>

            {diag ? (
              <div className="divide-y divide-black/[0.05] text-[12.5px]">
                <div className="py-2 flex items-center justify-between gap-4">
                  <span className="text-zinc-500 shrink-0">scanimage binary</span>
                  <span className="font-mono text-zinc-800 truncate">
                    {diag.scanimagePath}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <span className="text-zinc-500 shrink-0">SANE version</span>
                  <span className="font-mono text-zinc-800 truncate">
                    {diag.scanimageVersion || "—"}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <span className="text-zinc-500 shrink-0">Detected scanner</span>
                  <span className="font-mono text-zinc-800 truncate">
                    {diag.detectedScannerName} ({diag.detectedScannerId})
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <span className="text-zinc-500 shrink-0">CUPS printer</span>
                  <span className="font-mono text-zinc-800 truncate">
                    {diag.cupsPrinterName} ·{" "}
                    <span className="font-semibold">{diag.cupsPrinterStatus}</span>
                    {diag.cupsDeviceUri ? ` (${diag.cupsDeviceUri})` : ""}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <span className="text-zinc-500 shrink-0">Settings file</span>
                  <span className="font-mono text-[11.5px] text-zinc-500 truncate">
                    {diag.settingsFilePath}
                  </span>
                </div>
              </div>
            ) : (
              <div className="py-4 text-[12px] text-zinc-400 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Inspecting SANE and CUPS...
              </div>
            )}
          </section>

          {/* 4. About Canon G-Series Desk */}
          <section className="rounded-2xl bg-white border border-black/[0.07] shadow-xs p-5">
            <div className="flex items-start gap-4">
              <img
                src="/appicon.png"
                alt="Canon G-Series Desk icon"
                className="w-14 h-14 rounded-2xl shadow-sm shrink-0"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-[15px] font-semibold text-zinc-900">
                    Canon G-Series Desk
                  </h2>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#007AFF]/10 text-[#0066D6]">
                    v0.2.0
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600">
                    MIT License
                  </span>
                </div>
                <p className="text-[12.5px] text-zinc-600 leading-relaxed">
                  A native macOS desktop utility for scanning, enhancing,
                  organizing, and printing documents with Canon PIXMA G-Series
                  printers using SANE and CUPS.
                </p>
                <div className="pt-1 text-[12px] text-zinc-500 flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span>
                    Created by{" "}
                    <span className="font-medium text-zinc-800">
                      Moses Mwila (Zykar Solutions)
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
