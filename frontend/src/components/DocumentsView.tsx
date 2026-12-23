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
  Search,
  FolderOpen,
  Pencil,
  Trash2,
  Printer,
  FileText,
  Layers,
  Check,
  X,
} from "lucide-react";
import {
  DocumentsApp,
  EnhanceApp,
  PdfApp,
  ScannerApp,
} from "../../bindings/changeme";
import type { SessionInfo } from "../../bindings/changeme/models";
import type { DocumentItem } from "../../bindings/changeme/internal/documents";
import type { ScannedPage } from "./ScanView";
import { BeforeAfterSlider } from "./BeforeAfterSlider";

type DocumentsSubTab = "library" | "enhance";
type LibraryFilter = "all" | "session" | "pdf";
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
  initialSubTab?: DocumentsSubTab;
  onEnhancedSaved: (originalPath: string, enhancedPath: string | null) => void;
  onGoToScan: () => void;
  onGoToPdfTools: () => void;
  onPrintFile: (filePath: string) => void;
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

function formatDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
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
  initialSubTab = "library",
  onEnhancedSaved,
  onGoToScan,
  onGoToPdfTools,
  onPrintFile,
}) => {
  const [subTab, setSubTab] = useState<DocumentsSubTab>(initialSubTab);

  // Sync subTab when parent explicitly navigates to Enhance from ScanView
  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // --- LIBRARY WORKSPACE STATE ---
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>("all");
  const [libraryItems, setLibraryItems] = useState<DocumentItem[]>([]);
  const [thumbMap, setThumbMap] = useState<Record<string, string>>({});
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>("");
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);

  // --- ENHANCE EDITOR STATE ---
  const [savedSessions, setSavedSessions] = useState<SessionInfo[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(false);
  const [selectedSource, setSelectedSource] = useState<string>(
    activeSessionPages.length > 0 ? "__active__" : ""
  );

  const [pages, setPages] = useState<EditorPageItem[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [isLoadingPages, setIsLoadingPages] = useState(false);

  const [settingsByPath, setSettingsByPath] = useState<
    Record<string, PageSettings>
  >({});

  const [origPreviewUrl, setOrigPreviewUrl] = useState<string>("");
  const [enhPreviewUrl, setEnhPreviewUrl] = useState<string>("");
  const [isRenderingPreview, setIsRenderingPreview] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewReqIdRef = useRef<number>(0);

  // Load workspace library items (with debounced search)
  const loadLibrary = useCallback(async (query: string) => {
    setIsLoadingLibrary(true);
    setLibraryError(null);
    try {
      const items = (await DocumentsApp.ListItems(query)) ?? [];
      setLibraryItems(items);

      // Load thumbnails for scan sessions in parallel
      const sessionItems = items.filter(
        (i) => i.kind === "session" && i.thumbnailPath
      );
      const entries = await Promise.all(
        sessionItems.map(async (item) => {
          try {
            const url = await ScannerApp.GetImageDataURL(item.thumbnailPath);
            return [item.path, url] as const;
          } catch {
            return [item.path, ""] as const;
          }
        })
      );
      setThumbMap((prev) => {
        const next = { ...prev };
        for (const [k, v] of entries) {
          if (v) next[k] = v;
        }
        return next;
      });
    } catch (err: any) {
      setLibraryError(err?.message || String(err));
    } finally {
      setIsLoadingLibrary(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      loadLibrary(searchQuery);
    }, 150);
    return () => clearTimeout(t);
  }, [searchQuery, loadLibrary]);

  // Load saved sessions for Enhance Editor
  const loadSessions = useCallback(async () => {
    setIsLoadingSessions(true);
    try {
      const list = (await PdfApp.ListSessions()) ?? [];
      setSavedSessions(list);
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
        if (
          prev &&
          prev !== "__active__" &&
          list.some((s) => s.sessionId === prev)
        ) {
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

  // Library actions
  const startRename = (item: DocumentItem) => {
    setRenamingPath(item.path);
    setRenameDraft(item.name);
    setConfirmDeletePath(null);
    setLibraryError(null);
  };

  const commitRename = async (itemPath: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingPath(null);
      return;
    }
    try {
      await DocumentsApp.RenameItem(itemPath, trimmed);
      setRenamingPath(null);
      await Promise.all([loadLibrary(searchQuery), loadSessions()]);
    } catch (err: any) {
      setLibraryError(err?.message || String(err));
    }
  };

  const handleDelete = async (itemPath: string) => {
    setLibraryError(null);
    try {
      await DocumentsApp.DeleteItem(itemPath);
      setConfirmDeletePath(null);
      await Promise.all([loadLibrary(searchQuery), loadSessions()]);
    } catch (err: any) {
      setLibraryError(err?.message || String(err));
    }
  };

  const handleReveal = async (itemPath: string) => {
    try {
      await DocumentsApp.RevealInFinder(itemPath);
    } catch (err: any) {
      setLibraryError(err?.message || String(err));
    }
  };

  const openSessionInEnhancer = (sessionName: string) => {
    setSelectedSource(sessionName);
    setSubTab("enhance");
  };

  // Hydrate Enhance Editor pages when selected session changes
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

  // Debounced live Before/After preview
  useEffect(() => {
    if (subTab !== "enhance" || !activePage) {
      return;
    }

    const reqId = ++previewReqIdRef.current;
    setIsRenderingPreview(true);

    const timer = setTimeout(async () => {
      try {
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
    subTab,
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

  const handleSaveAllPages = async () => {
    if (pages.length === 0 || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const results = await EnhanceApp.EnhanceAllPages(
        pages.map((p) => p.originalPath),
        activeSettings.preset,
        activeSettings.brightness,
        activeSettings.contrast,
        activeSettings.rotation
      );
      for (const res of results ?? []) {
        if (res) {
          onEnhancedSaved(
            res.originalPath,
            res.hasEnhancedFile ? res.enhancedPath : null
          );
          if (activePage && res.originalPath === activePage.originalPath) {
            setOrigPreviewUrl(res.originalDataUrl);
            setEnhPreviewUrl(res.enhancedDataUrl);
          }
        }
      }
      setStatusMessage(
        `Applied to all ${pages.length} ${
          pages.length === 1 ? "page" : "pages"
        } (originals untouched)`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || String(err) || "Failed to enhance all pages.");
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

  const filteredLibrary = libraryItems.filter((item) =>
    libraryFilter === "all" ? true : item.kind === libraryFilter
  );

  const isSavedEnhanced = activePage
    ? Boolean(enhancedPaths[activePage.originalPath])
    : false;

  return (
    <div className="h-full flex flex-col bg-[#f5f5f7]">
      {/* Top Toolbar */}
      <header className="wails-drag h-12 shrink-0 px-6 border-b border-black/[0.06] bg-white/75 backdrop-blur-xl flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-[14px] font-semibold text-zinc-900">Documents</h1>
          <div className="wails-nodrag inline-flex p-0.5 rounded-lg bg-black/[0.06]">
            <button
              type="button"
              onClick={() => setSubTab("library")}
              className={`px-3 py-1 rounded-md text-[12px] font-medium transition-all ${
                subTab === "library"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              Library
            </button>
            <button
              type="button"
              onClick={() => setSubTab("enhance")}
              className={`px-3 py-1 rounded-md text-[12px] font-medium transition-all flex items-center gap-1 ${
                subTab === "enhance"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              <Sparkles className="w-3 h-3 text-[#007AFF]" />
              Enhance Editor
            </button>
          </div>
        </div>

        <div className="wails-nodrag flex items-center gap-2">
          {subTab === "enhance" && (
            <>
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
            </>
          )}

          <button
            type="button"
            onClick={() => {
              loadLibrary(searchQuery);
              loadSessions();
            }}
            disabled={isLoadingLibrary || isLoadingSessions}
            title="Refresh workspace"
            className="p-1.5 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.1] text-zinc-600 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                isLoadingLibrary || isLoadingSessions ? "animate-spin" : ""
              }`}
            />
          </button>
        </div>
      </header>

      {/* SUB-TAB 1: LOCAL DOCUMENTS WORKSPACE */}
      {subTab === "library" && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Search & Filter Bar */}
          <div className="shrink-0 px-6 py-3.5 border-b border-black/[0.05] bg-white/50 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search sessions and exported PDFs..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white border border-black/[0.1] text-[12.5px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
              />
            </div>

            <div className="inline-flex p-0.5 rounded-lg bg-black/[0.05]">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "session", label: "Scan Sessions" },
                  { id: "pdf", label: "Exported PDFs" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLibraryFilter(f.id)}
                  className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-all ${
                    libraryFilter === f.id
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Items List */}
          <div className="flex-1 overflow-y-auto p-6">
            <div className="max-w-5xl mx-auto space-y-3">
              {libraryError && (
                <div className="rounded-xl bg-red-50 border border-red-200/80 px-3.5 py-2.5 text-[12px] text-red-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{libraryError}</span>
                </div>
              )}

              {isLoadingLibrary && libraryItems.length === 0 ? (
                <div className="py-20 flex items-center justify-center gap-2 text-[13px] text-zinc-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#007AFF]" />
                  Loading ~/Pictures/CanonGSeriesDesk/...
                </div>
              ) : filteredLibrary.length === 0 ? (
                <div className="py-20 text-center max-w-sm mx-auto">
                  <div className="w-14 h-14 rounded-2xl bg-white border border-black/[0.07] shadow-xs flex items-center justify-center mx-auto mb-4">
                    <FolderOpen className="w-6 h-6 text-zinc-400" />
                  </div>
                  <h2 className="text-[15px] font-semibold text-zinc-800">
                    {searchQuery
                      ? "No Matching Documents"
                      : "Workspace Is Empty"}
                  </h2>
                  <p className="text-[12.5px] text-zinc-500 mt-1.5 leading-relaxed">
                    {searchQuery
                      ? `Nothing matched "${searchQuery}" under ~/Pictures/CanonGSeriesDesk/.`
                      : "Scanned sessions and exported PDFs under ~/Pictures/CanonGSeriesDesk/ will appear here."}
                  </p>
                  {!searchQuery && (
                    <button
                      type="button"
                      onClick={onGoToScan}
                      className="mt-4 px-4 py-2 rounded-lg bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12.5px] font-medium shadow-xs transition-colors"
                    >
                      Start a Scan
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredLibrary.map((item) => {
                    const isSession = item.kind === "session";
                    const isRenaming = renamingPath === item.path;
                    const isConfirmDelete = confirmDeletePath === item.path;

                    return (
                      <div
                        key={item.id}
                        className="rounded-xl bg-white border border-black/[0.07] hover:border-black/[0.14] shadow-2xs px-4 py-3 flex items-center justify-between gap-4 transition-all"
                      >
                        {/* Thumbnail / Icon + Metadata */}
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          <div className="w-11 h-12 rounded-lg bg-zinc-100 border border-black/[0.06] flex items-center justify-center overflow-hidden shrink-0">
                            {isSession && thumbMap[item.path] ? (
                              <img
                                src={thumbMap[item.path]}
                                alt={item.name}
                                className="w-full h-full object-cover"
                              />
                            ) : isSession ? (
                              <Layers className="w-5 h-5 text-amber-500" />
                            ) : (
                              <FileText className="w-5 h-5 text-red-500" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            {isRenaming ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  autoFocus
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") commitRename(item.path);
                                    if (e.key === "Escape") setRenamingPath(null);
                                  }}
                                  className="px-2 py-0.5 rounded-md border border-[#007AFF] text-[13px] text-zinc-900 bg-white focus:outline-none w-60"
                                />
                                <button
                                  type="button"
                                  onClick={() => commitRename(item.path)}
                                  className="p-1 rounded-md bg-[#007AFF] text-white"
                                  title="Save name"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRenamingPath(null)}
                                  className="p-1 rounded-md bg-zinc-100 text-zinc-600"
                                  title="Cancel"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-[13.5px] font-semibold text-zinc-900 truncate">
                                  {item.name}
                                </span>
                                <span
                                  className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                                    isSession
                                      ? "bg-amber-500/10 text-amber-700"
                                      : "bg-red-500/10 text-red-700"
                                  }`}
                                >
                                  {isSession ? "Session" : "PDF"}
                                </span>
                              </div>
                            )}

                            <div className="text-[11.5px] text-zinc-500 mt-0.5 flex items-center gap-2 flex-wrap">
                              {isSession && (
                                <>
                                  <span>
                                    {item.pageCount}{" "}
                                    {item.pageCount === 1 ? "page" : "pages"}
                                  </span>
                                  <span>·</span>
                                </>
                              )}
                              <span>{formatBytes(item.sizeBytes)}</span>
                              {item.modifiedAt && (
                                <>
                                  <span>·</span>
                                  <span>{formatDate(item.modifiedAt)}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isSession ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openSessionInEnhancer(item.name)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#007AFF]/10 hover:bg-[#007AFF]/15 text-[#0066D6] text-[11.5px] font-medium transition-colors flex items-center gap-1"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                Enhance
                              </button>
                              <button
                                type="button"
                                onClick={onGoToPdfTools}
                                className="px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200/70 text-zinc-700 text-[11.5px] font-medium transition-colors"
                              >
                                PDF
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onPrintFile(item.path)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 text-[11.5px] font-medium transition-colors flex items-center gap-1"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Print
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => startRename(item)}
                            title="Rename"
                            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleReveal(item.path)}
                            title="Reveal in Finder"
                            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 transition-colors"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                          </button>

                          {isConfirmDelete ? (
                            <div className="flex items-center gap-1 pl-1">
                              <button
                                type="button"
                                onClick={() => handleDelete(item.path)}
                                className="px-2 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePath(null)}
                                className="px-2 py-1 rounded-md bg-zinc-100 text-zinc-600 text-[11px] font-medium"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePath(item.path)}
                              title="Delete"
                              className="p-1.5 rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: DOCUMENT ENHANCEMENT EDITOR */}
      {subTab === "enhance" && (
        <>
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
                      <span className="font-medium text-[#0066D6]">
                        Enhanced
                      </span>{" "}
                      · Lossless original is never overwritten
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
                {isSavedEnhanced && (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200/70 px-3 py-1.5 text-[11.5px] font-medium text-emerald-700 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Enhanced copy saved in enhanced/
                  </div>
                )}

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
                        updateActiveSettings({
                          brightness: Number(e.target.value),
                        })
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
                        updateActiveSettings({
                          contrast: Number(e.target.value),
                        })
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
                        Apply &amp; Save Page
                      </>
                    )}
                  </button>

                  {pages.length > 1 && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={handleSaveAllPages}
                      className="w-full py-2 px-4 rounded-xl bg-[#007AFF]/10 hover:bg-[#007AFF]/15 text-[#0066D6] disabled:opacity-50 text-[12px] font-medium transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Apply to All Pages ({pages.length})
                    </button>
                  )}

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
        </>
      )}
    </div>
  );
};
