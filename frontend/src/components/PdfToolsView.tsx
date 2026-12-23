import React, { useState, useEffect, useCallback } from "react";
import {
  FileStack,
  RotateCw,
  Trash2,
  ArrowUp,
  ArrowDown,
  Download,
  FolderOpen,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Plus,
  RotateCcw,
  GripVertical,
  FileText,
  Sparkles,
} from "lucide-react";
import { PdfApp, ScannerApp } from "../../bindings/changeme";
import type { ExportResult, SessionInfo } from "../../bindings/changeme/models";
import type { PageSpec } from "../../bindings/changeme/internal/pdf";
import type { ScannedPage } from "./ScanView";

type ToolTab = "export" | "merge";
type PageSizeOption = "A4" | "Letter" | "Original";
type CompressionOption = "email" | "balanced" | "archival";

interface EditablePage {
  id: string;
  filePath: string;
  enhancedPath?: string;
  fileName: string;
  rotation: number; // 0, 90, 180, 270
  previewUrl: string;
  enhancedPreviewUrl?: string;
}

interface PdfToolsViewProps {
  activeSessionId: string;
  activeSessionPages: ScannedPage[];
  enhancedPaths: Record<string, string>;
  defaultCompression?: CompressionOption;
  onGoToScan: () => void;
}

const PAGE_SIZES: { key: PageSizeOption; label: string; detail: string }[] = [
  { key: "A4", label: "A4", detail: "210 × 297 mm" },
  { key: "Letter", label: "Letter", detail: "215.9 × 279.4 mm" },
  { key: "Original", label: "Original", detail: "Match scan size" },
];

const COMPRESSION_PRESETS: {
  key: CompressionOption;
  label: string;
  badge: string;
  detail: string;
}[] = [
  {
    key: "email",
    label: "Email-Friendly",
    badge: "~150 DPI · Q74",
    detail: "Smallest file size — ideal for email & web uploads",
  },
  {
    key: "balanced",
    label: "Balanced",
    badge: "~200 DPI · Q82",
    detail: "Crisp text with compact file size for everyday docs",
  },
  {
    key: "archival",
    label: "Archival",
    badge: "300+ DPI · Q92",
    detail: "Preserves original resolution and maximum detail",
  },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val < 10 && idx > 0 ? val.toFixed(2) : val.toFixed(1)} ${units[idx]}`;
}

function baseName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

export const PdfToolsView: React.FC<PdfToolsViewProps> = ({
  activeSessionId,
  activeSessionPages,
  enhancedPaths,
  defaultCompression = "email",
  onGoToScan,
}) => {
  const [tab, setTab] = useState<ToolTab>("export");

  // Saved sessions on disk
  const [savedSessions, setSavedSessions] = useState<SessionInfo[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(false);
  const [selectedSource, setSelectedSource] = useState<string>(
    activeSessionPages.length > 0 ? "__active__" : ""
  );

  // Editable page list for export
  const [pages, setPages] = useState<EditablePage[]>([]);
  const [isLoadingPages, setIsLoadingPages] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Export settings
  const [pageSize, setPageSize] = useState<PageSizeOption>("A4");
  const [compression, setCompression] =
    useState<CompressionOption>(defaultCompression);
  const [useEnhanced, setUseEnhanced] = useState<boolean>(true);
  const [estimatedBytes, setEstimatedBytes] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<ExportResult | null>(null);

  // Merge PDFs state
  const [mergePaths, setMergePaths] = useState<string[]>([]);
  const [isMerging, setIsMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [lastMerge, setLastMerge] = useState<ExportResult | null>(null);

  const loadSavedSessions = useCallback(async () => {
    setIsLoadingSessions(true);
    try {
      const list = (await PdfApp.ListSessions()) ?? [];
      setSavedSessions(list);
      setSelectedSource((prev) => {
        if (prev === "__active__" && activeSessionPages.length > 0) return prev;
        if (prev && prev !== "__active__" && list.some((s) => s.sessionId === prev)) {
          return prev;
        }
        if (activeSessionPages.length > 0) return "__active__";
        return list.length > 0 ? list[0].sessionId : "";
      });
    } catch (err) {
      console.error("Failed to list sessions:", err);
    } finally {
      setIsLoadingSessions(false);
    }
  }, [activeSessionPages.length]);

  useEffect(() => {
    loadSavedSessions();
  }, [loadSavedSessions]);

  // Populate editable pages when source changes
  const hydratePagesFromSource = useCallback(
    async (sourceKey: string) => {
      setExportError(null);
      setLastExport(null);

      if (sourceKey === "__active__" && activeSessionPages.length > 0) {
        const loaded = await Promise.all(
          activeSessionPages.map(async (p, idx) => {
            const enhPath = enhancedPaths[p.filePath];
            let enhancedPreviewUrl: string | undefined;
            if (enhPath) {
              try {
                enhancedPreviewUrl = await ScannerApp.GetImageDataURL(enhPath);
              } catch {
                enhancedPreviewUrl = undefined;
              }
            }
            return {
              id: `${p.sessionId}-${p.pageNumber}-${idx}`,
              filePath: p.filePath,
              enhancedPath: enhPath,
              fileName: baseName(p.filePath),
              rotation: 0,
              previewUrl: p.previewUrl,
              enhancedPreviewUrl,
            };
          })
        );
        setPages(loaded);
        return;
      }

      const session = savedSessions.find((s) => s.sessionId === sourceKey);
      if (!session || !session.pagePaths || session.pagePaths.length === 0) {
        setPages([]);
        return;
      }

      setIsLoadingPages(true);
      try {
        const diskEnhanced = session.enhancedMap ?? {};
        const loaded = await Promise.all(
          session.pagePaths.map(async (fp, idx) => {
            const enhPath = enhancedPaths[fp] || diskEnhanced[fp];
            let previewUrl = "";
            let enhancedPreviewUrl: string | undefined;
            try {
              previewUrl = await ScannerApp.GetImageDataURL(fp);
            } catch {
              previewUrl = "";
            }
            if (enhPath) {
              try {
                enhancedPreviewUrl = await ScannerApp.GetImageDataURL(enhPath);
              } catch {
                enhancedPreviewUrl = undefined;
              }
            }
            return {
              id: `${session.sessionId}-${idx}-${fp}`,
              filePath: fp,
              enhancedPath: enhPath,
              fileName: baseName(fp),
              rotation: 0,
              previewUrl,
              enhancedPreviewUrl,
            };
          })
        );
        setPages(loaded);
      } finally {
        setIsLoadingPages(false);
      }
    },
    [activeSessionPages, savedSessions, enhancedPaths]
  );

  useEffect(() => {
    if (selectedSource) {
      hydratePagesFromSource(selectedSource);
    } else {
      setPages([]);
    }
  }, [selectedSource, hydratePagesFromSource]);

  // Recompute estimated output size whenever pages or compression preset changes
  useEffect(() => {
    if (pages.length === 0) {
      setEstimatedBytes(null);
      return;
    }
    let cancelled = false;
    PdfApp.EstimateExportSize(
      pages.map((p) => (useEnhanced && p.enhancedPath ? p.enhancedPath : p.filePath)),
      compression
    )
      .then((est) => {
        if (!cancelled) setEstimatedBytes(est);
      })
      .catch(() => {
        if (!cancelled) setEstimatedBytes(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pages, compression, useEnhanced]);

  // Page manipulation handlers (purely in-memory; original PNGs remain untouched)
  const movePage = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= pages.length || fromIndex === toIndex) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const rotatePage = (index: number) => {
    setPages((prev) =>
      prev.map((p, idx) =>
        idx === index ? { ...p, rotation: (p.rotation + 90) % 360 } : p
      )
    );
  };

  const deletePage = (index: number) => {
    setPages((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleExportPDF = async () => {
    if (pages.length === 0 || isExporting) return;
    setExportError(null);

    const labelId =
      selectedSource === "__active__"
        ? activeSessionId || "Scan"
        : selectedSource || "Scan";
    const defaultFilename = `CanonGDesk-${labelId}.pdf`;

    try {
      const destPath = await PdfApp.SavePDFDialog(defaultFilename);
      if (!destPath) {
        // User cancelled save dialog
        return;
      }

      setIsExporting(true);
      const specs: PageSpec[] = pages.map((p) => ({
        filePath: useEnhanced && p.enhancedPath ? p.enhancedPath : p.filePath,
        rotation: p.rotation,
      }));

      const result = await PdfApp.ExportPDF({
        pages: specs,
        pageSize,
        compression,
        destinationPath: destPath,
      });

      if (result) {
        setLastExport(result);
      }
    } catch (err: any) {
      setExportError(err?.message || String(err) || "Failed to export PDF.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleOpenInFinder = async (path: string) => {
    try {
      await PdfApp.OpenInFinder(path);
    } catch (err) {
      console.error("OpenInFinder failed:", err);
    }
  };

  // Merge PDFs handlers
  const handleAddMergePDFs = async () => {
    setMergeError(null);
    try {
      const picked = (await PdfApp.OpenPDFsDialog()) ?? [];
      if (picked.length > 0) {
        setMergePaths((prev) => {
          const existing = new Set(prev);
          const additions = picked.filter((p) => !existing.has(p));
          return [...prev, ...additions];
        });
      }
    } catch (err: any) {
      setMergeError(err?.message || String(err));
    }
  };

  const moveMergeFile = (from: number, to: number) => {
    if (to < 0 || to >= mergePaths.length) return;
    setMergePaths((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const handleMergePDFs = async () => {
    if (mergePaths.length < 2 || isMerging) return;
    setMergeError(null);
    try {
      const destPath = await PdfApp.SavePDFDialog("Merged-Document.pdf");
      if (!destPath) return;

      setIsMerging(true);
      const result = await PdfApp.MergePDFs(mergePaths, destPath);
      if (result) {
        setLastMerge(result);
      }
    } catch (err: any) {
      setMergeError(err?.message || String(err) || "Failed to merge PDFs.");
    } finally {
      setIsMerging(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#f5f5f7]">
      {/* Top Toolbar */}
      <header className="wails-drag h-12 shrink-0 px-6 border-b border-black/[0.06] bg-white/75 backdrop-blur-xl flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="text-[14px] font-semibold text-zinc-900">PDF Tools</h1>
          <div className="wails-nodrag inline-flex p-0.5 rounded-lg bg-black/[0.06]">
            <button
              type="button"
              onClick={() => setTab("export")}
              className={`px-3 py-1 rounded-md text-[12px] font-medium transition-all ${
                tab === "export"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              Export Session
            </button>
            <button
              type="button"
              onClick={() => setTab("merge")}
              className={`px-3 py-1 rounded-md text-[12px] font-medium transition-all ${
                tab === "merge"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              Merge PDFs
            </button>
          </div>
        </div>

        {tab === "export" && (
          <div className="wails-nodrag flex items-center gap-2">
            <select
              value={selectedSource}
              onChange={(e) => setSelectedSource(e.target.value)}
              disabled={isLoadingSessions || isExporting}
              className="rounded-lg bg-white border border-black/[0.12] px-2.5 py-1 text-[12px] text-zinc-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
            >
              {activeSessionPages.length > 0 && (
                <option value="__active__">
                  Active Session ({activeSessionPages.length}{" "}
                  {activeSessionPages.length === 1 ? "page" : "pages"})
                </option>
              )}
              {savedSessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>
                  Session {s.sessionId} ({s.pageCount}{" "}
                  {s.pageCount === 1 ? "page" : "pages"} ·{" "}
                  {formatBytes(s.totalBytes)})
                </option>
              ))}
              {activeSessionPages.length === 0 && savedSessions.length === 0 && (
                <option value="">No scan sessions found</option>
              )}
            </select>
            <button
              type="button"
              onClick={loadSavedSessions}
              disabled={isLoadingSessions}
              title="Refresh saved sessions"
              className="p-1.5 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.1] text-zinc-600 transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoadingSessions ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        )}
      </header>

      {/* EXPORT SESSION WORKSPACE */}
      {tab === "export" && (
        <div className="flex-1 min-h-0 flex">
          {/* Left Page Organizer Grid */}
          <section className="flex-1 min-w-0 h-full overflow-y-auto p-6">
            {isLoadingPages ? (
              <div className="h-full flex items-center justify-center text-zinc-500 text-[13px] gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#007AFF]" />
                Loading session pages...
              </div>
            ) : pages.length === 0 ? (
              <div className="h-full flex items-center justify-center">
                <div className="text-center max-w-sm">
                  <div className="w-14 h-14 rounded-2xl bg-white border border-black/[0.07] shadow-xs flex items-center justify-center mx-auto mb-4">
                    <FileStack className="w-6 h-6 text-zinc-400" />
                  </div>
                  <h2 className="text-[15px] font-semibold text-zinc-800">
                    No Pages to Export
                  </h2>
                  <p className="text-[12.5px] text-zinc-500 mt-1.5 leading-relaxed">
                    Scan one or more pages on the flatbed, or pick a saved scan
                    session above to reorder, rotate, and export as a compressed
                    PDF.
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
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-[13px] font-semibold text-zinc-800">
                      Pages ({pages.length})
                    </h2>
                    <p className="text-[11.5px] text-zinc-500">
                      Drag cards or use arrows to reorder · Original session PNGs
                      are never modified
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => hydratePagesFromSource(selectedSource)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.08] text-[11.5px] font-medium text-zinc-600 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset Order
                  </button>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
                  {pages.map((page, idx) => (
                    <div
                      key={page.id}
                      draggable
                      onDragStart={() => setDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIdx !== null && dragIdx !== idx) {
                          movePage(dragIdx, idx);
                        }
                        setDragIdx(null);
                      }}
                      onDragEnd={() => setDragIdx(null)}
                      className={`group rounded-xl bg-white border transition-all shadow-2xs overflow-hidden flex flex-col ${
                        dragIdx === idx
                          ? "border-[#007AFF] opacity-60 scale-[0.98]"
                          : "border-black/[0.08] hover:border-black/[0.18]"
                      }`}
                    >
                      {/* Thumbnail preview with live CSS rotation */}
                      <div className="relative aspect-[3/4] bg-zinc-100/90 flex items-center justify-center p-3 overflow-hidden">
                        <div className="absolute top-2 left-2 z-10 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10.5px] font-semibold backdrop-blur-xs">
                          <GripVertical className="w-3 h-3 opacity-75" />
                          {idx + 1}
                        </div>

                        {page.rotation !== 0 && (
                          <div className="absolute top-2 right-2 z-10 px-1.5 py-0.5 rounded-md bg-[#007AFF] text-white text-[10px] font-semibold">
                            {page.rotation}°
                          </div>
                        )}

                        {useEnhanced && page.enhancedPath && (
                          <div className="absolute bottom-2 left-2 z-10 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-600/90 text-white text-[9.5px] font-semibold backdrop-blur-xs">
                            <Sparkles className="w-2.5 h-2.5" />
                            Enhanced
                          </div>
                        )}

                        {(useEnhanced && page.enhancedPreviewUrl) || page.previewUrl ? (
                          <img
                            src={
                              useEnhanced && page.enhancedPreviewUrl
                                ? page.enhancedPreviewUrl
                                : page.previewUrl
                            }
                            alt={page.fileName}
                            style={{
                              transform: `rotate(${page.rotation}deg)`,
                            }}
                            className="max-h-full max-w-full object-contain rounded-xs shadow-xs transition-transform duration-200"
                          />
                        ) : (
                          <FileText className="w-8 h-8 text-zinc-300" />
                        )}
                      </div>

                      {/* Card Controls */}
                      <div className="px-2.5 py-2 border-t border-black/[0.06] bg-white flex items-center justify-between gap-1">
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => movePage(idx, idx - 1)}
                            title="Move earlier"
                            className="p-1 rounded-md text-zinc-600 hover:bg-zinc-100 disabled:opacity-30 transition-colors"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === pages.length - 1}
                            onClick={() => movePage(idx, idx + 1)}
                            title="Move later"
                            className="p-1 rounded-md text-zinc-600 hover:bg-zinc-100 disabled:opacity-30 transition-colors"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => rotatePage(idx)}
                            title="Rotate 90° clockwise"
                            className="p-1 rounded-md text-zinc-600 hover:bg-[#007AFF]/10 hover:text-[#007AFF] transition-colors"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deletePage(idx)}
                            title="Remove from PDF (keeps original PNG)"
                            className="p-1 rounded-md text-zinc-500 hover:bg-red-50 hover:text-red-600 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Right Export Settings Inspector */}
          <aside className="w-80 shrink-0 h-full overflow-y-auto border-l border-black/[0.07] bg-white/75 p-5 flex flex-col gap-5">
            {/* Page Size */}
            <div className="space-y-2">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Output Page Size
              </span>
              <div className="space-y-1.5">
                {PAGE_SIZES.map((opt) => {
                  const active = pageSize === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setPageSize(opt.key)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-all ${
                        active
                          ? "bg-[#007AFF]/[0.07] border-[#007AFF]/50 text-[#0055B8]"
                          : "bg-white border-black/[0.08] text-zinc-700 hover:border-black/[0.16]"
                      }`}
                    >
                      <span className="text-[12.5px] font-medium">
                        {opt.label}
                      </span>
                      <span
                        className={`text-[11px] ${
                          active ? "text-[#0066D6]/80" : "text-zinc-400"
                        }`}
                      >
                        {opt.detail}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <hr className="border-black/[0.06]" />

            {/* Compression Preset */}
            <div className="space-y-2">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Smart Compression
              </span>
              <div className="space-y-2">
                {COMPRESSION_PRESETS.map((preset) => {
                  const active = compression === preset.key;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setCompression(preset.key)}
                      className={`w-full px-3 py-2.5 rounded-xl border text-left transition-all ${
                        active
                          ? "bg-[#007AFF]/[0.07] border-[#007AFF]/50"
                          : "bg-white border-black/[0.08] hover:border-black/[0.16]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[12.5px] font-semibold ${
                            active ? "text-[#0055B8]" : "text-zinc-800"
                          }`}
                        >
                          {preset.label}
                        </span>
                        <span
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md ${
                            active
                              ? "bg-[#007AFF]/15 text-[#0055B8]"
                              : "bg-zinc-100 text-zinc-500"
                          }`}
                        >
                          {preset.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-1 leading-snug">
                        {preset.detail}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Size Estimate & Export Result */}
            <div className="mt-auto pt-2 space-y-3">
              {pages.some((p) => Boolean(p.enhancedPath)) && (
                <label className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50/80 border border-emerald-200/70 px-3 py-2 cursor-pointer">
                  <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-900">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Use enhanced images (
                    {pages.filter((p) => Boolean(p.enhancedPath)).length})
                  </span>
                  <input
                    type="checkbox"
                    checked={useEnhanced}
                    onChange={(e) => setUseEnhanced(e.target.checked)}
                    className="accent-emerald-600 rounded"
                  />
                </label>
              )}

              {estimatedBytes !== null && pages.length > 0 && (
                <div className="rounded-xl bg-[#f5f5f7] border border-black/[0.06] px-3 py-2.5 flex items-center justify-between">
                  <span className="text-[11.5px] text-zinc-500">
                    Estimated PDF size
                  </span>
                  <span className="text-[12.5px] font-semibold text-zinc-800 tabular-nums">
                    ~{formatBytes(estimatedBytes)}
                  </span>
                </div>
              )}

              {exportError && (
                <div className="rounded-lg bg-red-50 border border-red-200/80 px-3 py-2 text-[12px] text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-snug break-words">{exportError}</span>
                </div>
              )}

              {lastExport && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 p-3 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-semibold text-emerald-900 truncate">
                        {baseName(lastExport.filePath)}
                      </div>
                      <div className="text-[11px] text-emerald-700 mt-0.5">
                        Actual size:{" "}
                        <span className="font-semibold">
                          {formatBytes(lastExport.sizeBytes)}
                        </span>{" "}
                        · {lastExport.pageCount}{" "}
                        {lastExport.pageCount === 1 ? "page" : "pages"}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenInFinder(lastExport.filePath)}
                    className="w-full py-1.5 px-3 rounded-lg bg-white hover:bg-emerald-100/50 border border-emerald-300/70 text-emerald-800 text-[12px] font-medium transition-colors flex items-center justify-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Open in Finder
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={pages.length === 0 || isExporting}
                onClick={handleExportPDF}
                className="w-full py-2.5 px-4 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] active:bg-[#0055B8] disabled:bg-zinc-300 disabled:text-zinc-500 text-white text-[13px] font-medium shadow-xs transition-colors flex items-center justify-center gap-2"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Compressing & Saving...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Export PDF...
                  </>
                )}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* MERGE EXISTING PDFS WORKSPACE */}
      {tab === "merge" && (
        <div className="flex-1 min-h-0 overflow-y-auto p-8">
          <div className="max-w-2xl mx-auto space-y-5">
            <div className="rounded-2xl bg-white border border-black/[0.07] shadow-xs p-5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-[15px] font-semibold text-zinc-900">
                    Merge Existing PDFs
                  </h2>
                  <p className="text-[12px] text-zinc-500 mt-0.5">
                    Combine two or more PDF files in order using pure-Go PDF
                    merging.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddMergePDFs}
                  disabled={isMerging}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-[#007AFF]/10 hover:bg-[#007AFF]/15 text-[#0066D6] text-[12.5px] font-medium transition-colors flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add PDFs...
                </button>
              </div>

              {mergePaths.length === 0 ? (
                <div className="rounded-xl border border-dashed border-black/[0.14] py-10 text-center text-[12.5px] text-zinc-400">
                  Click &ldquo;Add PDFs...&rdquo; to select PDF files to merge
                </div>
              ) : (
                <div className="space-y-2">
                  {mergePaths.map((p, idx) => (
                    <div
                      key={p}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[#f5f5f7] border border-black/[0.06]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 h-5 rounded-md bg-white border border-black/[0.08] text-[11px] font-semibold text-zinc-600 flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium text-zinc-800 truncate">
                            {baseName(p)}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate">
                            {p}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveMergeFile(idx, idx - 1)}
                          className="p-1 rounded-md text-zinc-500 hover:bg-white disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === mergePaths.length - 1}
                          onClick={() => moveMergeFile(idx, idx + 1)}
                          className="p-1 rounded-md text-zinc-500 hover:bg-white disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setMergePaths((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="p-1 rounded-md text-zinc-500 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {mergeError && (
                <div className="rounded-lg bg-red-50 border border-red-200/80 px-3 py-2 text-[12px] text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{mergeError}</span>
                </div>
              )}

              {lastMerge && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-emerald-900 truncate">
                        Merged into {baseName(lastMerge.filePath)}
                      </div>
                      <div className="text-[11px] text-emerald-700">
                        Actual size: {formatBytes(lastMerge.sizeBytes)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenInFinder(lastMerge.filePath)}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-100/50 border border-emerald-300/70 text-emerald-800 text-[12px] font-medium flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Open in Finder
                  </button>
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={mergePaths.length < 2 || isMerging}
                  onClick={handleMergePDFs}
                  className="px-4 py-2 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] disabled:bg-zinc-300 disabled:text-zinc-500 text-white text-[13px] font-medium shadow-xs transition-colors flex items-center gap-2"
                >
                  {isMerging ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Merging...
                    </>
                  ) : (
                    <>
                      <FileStack className="w-4 h-4" />
                      Merge {mergePaths.length} PDFs...
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
