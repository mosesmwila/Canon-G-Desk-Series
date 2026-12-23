import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Sparkles,
  Sun,
  Contrast,
  RotateCw,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  FileStack,
  SlidersHorizontal,
  Image as ImageIcon,
} from "lucide-react";
import { EnhanceApp, PdfApp, ScannerApp } from "../../bindings/changeme";
import type { SessionInfo } from "../../bindings/changeme/models";
import type { ScannedPage } from "./ScanView";
import { BeforeAfterSlider } from "./BeforeAfterSlider";

type PresetKey = "original" | "clean_document" | "enhanced_colour";

interface EditorPageItem {
  originalPath: string;
  fileName: string;
  thumbUrl: string;
}

interface PageSettings {
  preset: PresetKey;
  brightness: number;
  contrast: number;
  rotation: number;
}

interface DocumentsViewProps {
  activeSessionId: string;
  activeSessionPages: ScannedPage[];
  enhancedPaths: Record<string, string>;
  onEnhancedSaved: (originalPath: string, enhancedPath: string | null) => void;
  onGoToScan: () => void;
  onGoToPdfTools: () => void;
}

const PRESETS: { key: PresetKey; label: string; desc: string }[] = [
  {
    key: "original",
    label: "Original",
    desc: "Lossless unprocessed flatbed scan",
  },
  {
    key: "clean_document",
    label: "Clean Document",
    desc: "Gentle shadow leveling & bright paper while keeping faint text legible",
  },
  {
    key: "enhanced_colour",
    label: "Enhanced Colour",
    desc: "Brighter paper background with vivid stamps, signatures & ink",
  },
];

const ROTATIONS = [0, 90, 180, 270];

function baseName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

const DEFAULT_SETTINGS: PageSettings = {
  preset: "original",
  brightness: 0,
  contrast: 0,
  rotation: 0,
};

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  activeSessionId,
  activeSessionPages,
  enhancedPaths,
  onEnhancedSaved,
  onGoToScan,
  onGoToPdfTools,
}) => {
  const [savedSessions, setSavedSessions] = useState<SessionInfo[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(false);
  const [selectedSource, setSelectedSource] = useState<string>(
    activeSessionPages.length > 0 ? "__active__" : ""
  );

  const [pages, setPages] = useState<EditorPageItem[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [isLoadingPages, setIsLoadingPages] = useState(false);

  // Per-page editing settings remembered while switching pages
  const [settingsByPath, setSettingsByPath] = useState<
    Record<string, PageSettings>
  >({});

  // Live preview URLs
  const [origPreviewUrl, setOrigPreviewUrl] = useState<string>("");
  const [enhPreviewUrl, setEnhPreviewUrl] = useState<string>("");
  const [isRenderingPreview, setIsRenderingPreview] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewReqIdRef = useRef<number>(0);

  const loadSessions = useCallback(async () => {
    setIsLoadingSessions(true);
    try {
      const list = (await PdfApp.ListSessions()) ?? [];
      setSavedSessions(list);
      // Sync any already-saved enhanced files from disk into app state
      for (const s of list) {
        if (s.enhancedMap) {
          for (const [orig, enh] of Object.entries(s.enhancedMap)) {
            if (enh && !enhancedPaths[orig]) {
              onEnhancedSaved(orig, enh);
            }
          }
        }
      }
      setSelectedSource((prev) => {
        if (prev === "__active__" && activeSessionPages.length > 0) return prev;
        if (prev && prev !== "__active__" && list.some((s) => s.sessionId === prev)) {
          return prev;
        }
        if (activeSessionPages.length > 0) return "__active__";
        return list.length > 0 ? list[0].sessionId : "";
      });
    } catch (err) {
      console.error("Failed to load sessions:", err);
    } finally {
      setIsLoadingSessions(false);
    }
  }, [activeSessionPages.length, enhancedPaths, onEnhancedSaved]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  // Hydrate page list when selected session changes
  useEffect(() => {
    let cancelled = false;
    const loadPages = async () => {
      setErrorMsg(null);
      setStatusMessage(null);

      if (selectedSource === "__active__" && activeSessionPages.length > 0) {
        setPages(
          activeSessionPages.map((p) => ({
            originalPath: p.filePath,
            fileName: baseName(p.filePath),
            thumbUrl: p.previewUrl,
          }))
        );
        setSelectedIdx(0);
        return;
      }

      const session = savedSessions.find((s) => s.sessionId === selectedSource);
      if (!session || !session.pagePaths || session.pagePaths.length === 0) {
        setPages([]);
        setSelectedIdx(0);
        return;
      }

      setIsLoadingPages(true);
      try {
        const items = await Promise.all(
          session.pagePaths.map(async (fp) => {
            let thumbUrl = "";
            try {
              thumbUrl = await ScannerApp.GetImageDataURL(fp);
            } catch {
              thumbUrl = "";
            }
            return {
              originalPath: fp,
              fileName: baseName(fp),
              thumbUrl,
            };
          })
        );
        if (!cancelled) {
          setPages(items);
          setSelectedIdx(0);
        }
      } finally {
        if (!cancelled) setIsLoadingPages(false);
      }
    };

    loadPages();
    return () => {
      cancelled = true;
    };
  }, [selectedSource, activeSessionPages, savedSessions]);

  const activePage = pages[selectedIdx] ?? null;
  const activeSettings: PageSettings = activePage
    ? settingsByPath[activePage.originalPath] ?? DEFAULT_SETTINGS
    : DEFAULT_SETTINGS;

  const updateActiveSettings = (patch: Partial<PageSettings>) => {
    if (!activePage) return;
    setStatusMessage(null);
    setErrorMsg(null);
    setSettingsByPath((prev) => ({
      ...prev,
      [activePage.originalPath]: {
        ...(prev[activePage.originalPath] ?? DEFAULT_SETTINGS),
        ...patch,
      },
    }));
  };

  // Debounced live Before/After preview generation
  useEffect(() => {
    if (!activePage) {
      setOrigPreviewUrl("");
      setEnhPreviewUrl("");
      return;
    }

    const reqId = ++previewReqIdRef.current;
    setIsRenderingPreview(true);

    const timer = setTimeout(async () => {
      try {
        // If user hasn't touched settings yet and a saved enhanced file exists on disk, show that pair
        const hasLocalEdit = Boolean(settingsByPath[activePage.originalPath]);
        if (!hasLocalEdit && enhancedPaths[activePage.originalPath]) {
          const pair = await EnhanceApp.GetPagePreviewPair(
            activePage.originalPath
          );
          if (reqId === previewReqIdRef.current && pair) {
            setOrigPreviewUrl(pair.originalDataUrl);
            setEnhPreviewUrl(pair.enhancedDataUrl);
          }
        } else {
          const res = await EnhanceApp.PreviewEnhancement({
            sourcePath: activePage.originalPath,
            preset: activeSettings.preset,
            brightness: activeSettings.brightness,
            contrast: activeSettings.contrast,
            rotation: activeSettings.rotation,
          });
          if (reqId === previewReqIdRef.current && res) {
            setOrigPreviewUrl(res.originalDataUrl);
            setEnhPreviewUrl(res.enhancedDataUrl);
          }
        }
      } catch (err: any) {
        if (reqId === previewReqIdRef.current) {
          setErrorMsg(err?.message || String(err));
        }
      } finally {
        if (reqId === previewReqIdRef.current) {
          setIsRenderingPreview(false);
        }
      }
    }, 120);

    return () => clearTimeout(timer);
  }, [
    activePage?.originalPath,
    activeSettings.preset,
    activeSettings.brightness,
    activeSettings.contrast,
    activeSettings.rotation,
    enhancedPaths,
    settingsByPath,
  ]);

  const handleSaveEnhancement = async () => {
    if (!activePage || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const res = await EnhanceApp.EnhancePage({
        sourcePath: activePage.originalPath,
        preset: activeSettings.preset,
        brightness: activeSettings.brightness,
        contrast: activeSettings.contrast,
        rotation: activeSettings.rotation,
      });
      if (res) {
        setOrigPreviewUrl(res.originalDataUrl);
        setEnhPreviewUrl(res.enhancedDataUrl);
        onEnhancedSaved(
          res.originalPath,
          res.hasEnhancedFile ? res.enhancedPath : null
        );
        setStatusMessage(
          res.hasEnhancedFile
            ? "Saved to enhanced/ subfolder (original untouched)"
            : "Using original lossless PNG"
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || String(err) || "Failed to save enhancement.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRevert = async () => {
    if (!activePage || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      await EnhanceApp.RevertPage(activePage.originalPath);
      onEnhancedSaved(activePage.originalPath, null);
      setSettingsByPath((prev) => ({
        ...prev,
        [activePage.originalPath]: { ...DEFAULT_SETTINGS },
      }));
      setStatusMessage("Reverted to lossless original PNG");
    } catch (err: any) {
      setErrorMsg(err?.message || String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const isSavedEnhanced = activePage
    ? Boolean(enhancedPaths[activePage.originalPath])
    : false;

  return (
    <div className="h-full flex flex-col bg-[#f5f5f7]">
      {/* Top Toolbar */}
      <header className="wails-drag h-12 shrink-0 px-6 border-b border-black/[0.06] bg-white/75 backdrop-blur-xl flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-[14px] font-semibold text-zinc-900">
            Document Editor
          </h1>
          {activePage && isSavedEnhanced && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700">
              <Sparkles className="w-3 h-3" />
              Enhanced Saved
            </span>
          )}
        </div>

        <div className="wails-nodrag flex items-center gap-2">
          <select
            value={selectedSource}
            onChange={(e) => setSelectedSource(e.target.value)}
            disabled={isLoadingSessions}
            className="rounded-lg bg-white border border-black/[0.12] px-2.5 py-1 text-[12px] text-zinc-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
          >
            {activeSessionPages.length > 0 && (
              <option value="__active__">
                Active Session {activeSessionId ? `(${activeSessionId})` : ""} ·{" "}
                {activeSessionPages.length}{" "}
                {activeSessionPages.length === 1 ? "page" : "pages"}
              </option>
            )}
            {savedSessions.map((s) => (
              <option key={s.sessionId} value={s.sessionId}>
                Session {s.sessionId} ({s.pageCount}{" "}
                {s.pageCount === 1 ? "page" : "pages"})
              </option>
            ))}
            {activeSessionPages.length === 0 && savedSessions.length === 0 && (
              <option value="">No scan sessions found</option>
            )}
          </select>

          <button
            type="button"
            onClick={loadSessions}
            disabled={isLoadingSessions}
            title="Refresh sessions"
            className="p-1.5 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.1] text-zinc-600 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoadingSessions ? "animate-spin" : ""}`}
            />
          </button>

          {pages.length > 0 && (
            <button
              type="button"
              onClick={onGoToPdfTools}
              className="px-3 py-1.5 rounded-lg bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12px] font-medium shadow-2xs transition-colors flex items-center gap-1.5"
            >
              <FileStack className="w-3.5 h-3.5" />
              Export PDF
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      {isLoadingPages ? (
        <div className="flex-1 flex items-center justify-center text-zinc-500 text-[13px] gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#007AFF]" />
          Loading scan session...
        </div>
      ) : pages.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="text-center max-w-sm">
            <div className="w-14 h-14 rounded-2xl bg-white border border-black/[0.07] shadow-xs flex items-center justify-center mx-auto mb-4">
              <ImageIcon className="w-6 h-6 text-zinc-400" />
            </div>
            <h2 className="text-[15px] font-semibold text-zinc-800">
              No Documents to Enhance
            </h2>
            <p className="text-[12.5px] text-zinc-500 mt-1.5 leading-relaxed">
              Scan a page on your Canon G-Series flatbed first, then enhance
              lighting, contrast, and color non-destructively here.
            </p>
            <button
              type="button"
              onClick={onGoToScan}
              className="mt-4 px-4 py-2 rounded-lg bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12.5px] font-medium shadow-xs transition-colors"
            >
              Go to Scan
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex">
          {/* Left Page Filmstrip */}
          <aside className="w-32 shrink-0 h-full overflow-y-auto border-r border-black/[0.07] bg-white/60 p-3 space-y-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-1">
              Pages ({pages.length})
            </div>
            {pages.map((p, idx) => {
              const selected = idx === selectedIdx;
              const enhanced = Boolean(enhancedPaths[p.originalPath]);
              return (
                <button
                  key={p.originalPath}
                  type="button"
                  onClick={() => setSelectedIdx(idx)}
                  className={`w-full rounded-xl p-1.5 border transition-all text-left ${
                    selected
                      ? "bg-[#007AFF]/10 border-[#007AFF] shadow-2xs"
                      : "bg-white border-black/[0.08] hover:border-black/[0.18]"
                  }`}
                >
                  <div className="relative aspect-[3/4] rounded-md overflow-hidden bg-zinc-100 flex items-center justify-center">
                    {p.thumbUrl && (
                      <img
                        src={p.thumbUrl}
                        alt={p.fileName}
                        className="w-full h-full object-cover"
                      />
                    )}
                    {enhanced && (
                      <span
                        title="Enhanced version saved"
                        className="absolute top-1 right-1 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-xs"
                      >
                        <Sparkles className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </div>
                  <div
                    className={`mt-1 text-center text-[10.5px] font-medium ${
                      selected ? "text-[#0066D6]" : "text-zinc-600"
                    }`}
                  >
                    Page {idx + 1}
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Center Before/After Interactive Stage */}
          <section className="flex-1 min-w-0 h-full flex flex-col items-center justify-center p-6 bg-[#e9e9ed]/60 overflow-hidden">
            {origPreviewUrl && enhPreviewUrl ? (
              <div className="h-full w-full flex flex-col items-center justify-center gap-3">
                <BeforeAfterSlider
                  originalUrl={origPreviewUrl}
                  enhancedUrl={enhPreviewUrl}
                  isUpdating={isRenderingPreview}
                />
                <p className="text-[11.5px] text-zinc-500">
                  Drag the divider to compare{" "}
                  <span className="font-medium text-zinc-700">Original</span>{" "}
                  vs{" "}
                  <span className="font-medium text-[#0066D6]">Enhanced</span> ·
                  Lossless original is never overwritten
                </p>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-zinc-500 text-[13px]">
                <Loader2 className="w-4 h-4 animate-spin text-[#007AFF]" />
                Generating preview...
              </div>
            )}
          </section>

          {/* Right Document Enhancement Inspector */}
          <aside className="w-80 shrink-0 h-full overflow-y-auto border-l border-black/[0.07] bg-white/80 p-5 flex flex-col gap-5">
            {/* Presets */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                <Sparkles className="w-3.5 h-3.5 text-[#007AFF]" />
                Enhancement Preset
              </div>
              <div className="space-y-2">
                {PRESETS.map((p) => {
                  const active = activeSettings.preset === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      disabled={isSaving}
                      onClick={() => updateActiveSettings({ preset: p.key })}
                      className={`w-full px-3 py-2.5 rounded-xl border text-left transition-all ${
                        active
                          ? "bg-[#007AFF]/[0.07] border-[#007AFF]/50"
                          : "bg-white border-black/[0.08] hover:border-black/[0.16]"
                      }`}
                    >
                      <div
                        className={`text-[12.5px] font-semibold ${
                          active ? "text-[#0055B8]" : "text-zinc-800"
                        }`}
                      >
                        {p.label}
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                        {p.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <hr className="border-black/[0.06]" />

            {/* Manual Sliders */}
            <div className="space-y-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400" />
                Fine Adjustments
              </div>

              {/* Brightness */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="flex items-center gap-1.5 font-medium text-zinc-700">
                    <Sun className="w-3.5 h-3.5 text-amber-500" />
                    Brightness
                  </span>
                  <span className="font-mono text-[11.5px] text-zinc-500 tabular-nums">
                    {activeSettings.brightness > 0
                      ? `+${activeSettings.brightness}`
                      : activeSettings.brightness}
                  </span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={1}
                  value={activeSettings.brightness}
                  onChange={(e) =>
                    updateActiveSettings({ brightness: Number(e.target.value) })
                  }
                  className="w-full accent-[#007AFF] cursor-pointer"
                />
              </div>

              {/* Contrast */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="flex items-center gap-1.5 font-medium text-zinc-700">
                    <Contrast className="w-3.5 h-3.5 text-zinc-600" />
                    Contrast
                  </span>
                  <span className="font-mono text-[11.5px] text-zinc-500 tabular-nums">
                    {activeSettings.contrast > 0
                      ? `+${activeSettings.contrast}`
                      : activeSettings.contrast}
                  </span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={1}
                  value={activeSettings.contrast}
                  onChange={(e) =>
                    updateActiveSettings({ contrast: Number(e.target.value) })
                  }
                  className="w-full accent-[#007AFF] cursor-pointer"
                />
              </div>

              {/* Rotation */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="flex items-center gap-1.5 font-medium text-zinc-700">
                    <RotateCw className="w-3.5 h-3.5 text-zinc-500" />
                    Rotation
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    {activeSettings.rotation}°
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-black/[0.05]">
                  {ROTATIONS.map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => updateActiveSettings({ rotation: deg })}
                      className={`py-1 rounded-md text-[11.5px] font-medium transition-all ${
                        activeSettings.rotation === deg
                          ? "bg-white text-zinc-900 shadow-2xs"
                          : "text-zinc-600 hover:text-zinc-900"
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Save / Revert Actions */}
            <div className="mt-auto pt-2 space-y-2.5">
              {errorMsg && (
                <div className="rounded-lg bg-red-50 border border-red-200/80 px-3 py-2 text-[11.5px] text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span className="leading-snug">{errorMsg}</span>
                </div>
              )}

              {statusMessage && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200/80 px-3 py-2 text-[11.5px] text-emerald-800 flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <span className="leading-snug">{statusMessage}</span>
                </div>
              )}

              <button
                type="button"
                disabled={isSaving || !activePage}
                onClick={handleSaveEnhancement}
                className="w-full py-2.5 px-4 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] active:bg-[#0055B8] disabled:bg-zinc-300 text-white text-[13px] font-medium shadow-xs transition-colors flex items-center justify-center gap-2"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Saving Enhanced PNG...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Apply &amp; Save Enhancement
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={isSaving || !activePage}
                onClick={handleRevert}
                className="w-full py-2 px-4 rounded-xl bg-white hover:bg-zinc-50 border border-black/[0.1] text-zinc-700 text-[12px] font-medium transition-colors flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Revert to Original
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
