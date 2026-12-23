import React, { useState, useEffect, useCallback } from "react";
import { Events } from "@wailsio/runtime";
import {
  RefreshCw,
  ScanLine,
  X,
  Plus,
  CheckCircle2,
  AlertCircle,
  FileImage,
  FileStack,
  Sparkles,
  Loader2,
  Layers,
} from "lucide-react";
import { ScannerApp } from "../../bindings/changeme";
import type { Device, ScanOptions } from "../../bindings/changeme/internal/scanner";

export interface ScannedPage {
  sessionId: string;
  pageNumber: number;
  filePath: string;
  timestamp: string;
  previewUrl: string;
  mode: ScanMode;
  resolution: ResolutionOption;
  paperSizeLabel: string;
}

type ScanMode = "Color" | "Gray" | "Lineart";
type ResolutionOption = 75 | 150 | 300 | 600;
type PaperSizeKey = "A4" | "Letter" | "Full Flatbed";

interface PaperSizeSpec {
  key: PaperSizeKey;
  label: string;
  dimensions: string;
  widthMm: string;
  heightMm: string;
}

const MODES: ScanMode[] = ["Color", "Gray", "Lineart"];
const RESOLUTIONS: ResolutionOption[] = [75, 150, 300, 600];
const PAPER_SIZES: PaperSizeSpec[] = [
  {
    key: "A4",
    label: "A4",
    dimensions: "210 × 297 mm",
    widthMm: "210",
    heightMm: "297",
  },
  {
    key: "Letter",
    label: "Letter",
    dimensions: "215.9 × 279.4 mm",
    widthMm: "215.9",
    heightMm: "279.4",
  },
  {
    key: "Full Flatbed",
    label: "Full Flatbed",
    dimensions: "216 × 297 mm",
    widthMm: "216",
    heightMm: "297",
  },
];

interface ScanViewProps {
  sessionId: string;
  pages: ScannedPage[];
  onAddPage: (page: ScannedPage) => void;
  onFinishSession: () => { sessionId: string; pageCount: number };
  onEnhanceSession: () => void;
  onExportSession: () => void;
}

export const ScanView: React.FC<ScanViewProps> = ({
  sessionId,
  pages,
  onAddPage,
  onFinishSession,
  onEnhanceSession,
  onExportSession,
}) => {
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [isDiscovering, setIsDiscovering] = useState<boolean>(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

  const [mode, setMode] = useState<ScanMode>("Color");
  const [resolution, setResolution] = useState<ResolutionOption>(300);
  const [paperSize, setPaperSize] = useState<PaperSizeKey>("A4");

  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [progressStatus, setProgressStatus] = useState<string>("");
  const [scanError, setScanError] = useState<string | null>(null);

  const [selectedPageIdx, setSelectedPageIdx] = useState<number>(0);
  const [finishedBanner, setFinishedBanner] = useState<{
    sessionId: string;
    pageCount: number;
  } | null>(null);

  // Keep selected page index valid as pages are added or cleared
  useEffect(() => {
    if (pages.length === 0) {
      setSelectedPageIdx(0);
    } else if (selectedPageIdx >= pages.length) {
      setSelectedPageIdx(pages.length - 1);
    }
  }, [pages.length, selectedPageIdx]);

  const discoverScanners = useCallback(async () => {
    setIsDiscovering(true);
    setDiscoveryError(null);
    try {
      const found = await ScannerApp.DiscoverScanners();
      const list = found ?? [];
      setDevices(list);
      setSelectedDeviceId((prev) => {
        if (prev && list.some((d) => d.id === prev)) {
          return prev;
        }
        return list.length > 0 ? list[0].id : "";
      });
    } catch (err: any) {
      setDevices([]);
      setSelectedDeviceId("");
      setDiscoveryError(
        err?.message || String(err) || "Failed to discover SANE scanners."
      );
    } finally {
      setIsDiscovering(false);
    }
  }, []);

  // Auto-discover scanners on mount
  useEffect(() => {
    discoverScanners();
  }, [discoverScanners]);

  // Subscribe to Wails "scan:progress" events
  useEffect(() => {
    const cancelListener = Events.On("scan:progress", (event: any) => {
      const payload = event?.data ?? event;
      if (!payload) return;
      if (typeof payload.percent === "number") {
        setProgressPercent(Math.max(0, Math.min(100, payload.percent)));
      }
      if (typeof payload.status === "string") {
        setProgressStatus(payload.status);
      }
    });
    return () => {
      if (typeof cancelListener === "function") {
        cancelListener();
      }
    };
  }, []);

  const handleScan = async () => {
    if (!selectedDeviceId || isScanning) return;

    setScanError(null);
    setFinishedBanner(null);
    setIsScanning(true);
    setProgressPercent(0);
    setProgressStatus("Initializing scanner...");

    const sizeSpec =
      PAPER_SIZES.find((p) => p.key === paperSize) ?? PAPER_SIZES[0];
    const nextPageNumber = pages.length + 1;

    try {
      const opts: ScanOptions = {
        deviceId: selectedDeviceId,
        sessionId: sessionId,
        pageNumber: nextPageNumber,
        mode: mode,
        resolution: resolution,
        widthMm: sizeSpec.widthMm,
        heightMm: sizeSpec.heightMm,
      };

      const result = await ScannerApp.ScanPage(opts);
      if (!result) {
        throw new Error("Scanner returned an empty result.");
      }

      setProgressStatus("Loading preview...");
      const previewUrl = await ScannerApp.GetImageDataURL(result.filePath);

      const newPage: ScannedPage = {
        sessionId: result.sessionId,
        pageNumber: result.pageNumber,
        filePath: result.filePath,
        timestamp: result.timestamp,
        previewUrl,
        mode,
        resolution,
        paperSizeLabel: sizeSpec.label,
      };

      onAddPage(newPage);
      setSelectedPageIdx(pages.length); // Select newly scanned page
    } catch (err: any) {
      const msg = err?.message || String(err) || "Scan failed.";
      setScanError(msg);
    } finally {
      setIsScanning(false);
    }
  };

  const handleCancel = async () => {
    setProgressStatus("Cancelling scan...");
    try {
      await ScannerApp.CancelScan();
    } catch (err) {
      console.error("CancelScan failed:", err);
    }
  };

  const handleFinishSession = () => {
    const summary = onFinishSession();
    if (summary.pageCount > 0) {
      setFinishedBanner(summary);
    }
    setScanError(null);
    setProgressPercent(0);
    setProgressStatus("");
  };

  const activePage = pages[selectedPageIdx] ?? null;

  return (
    <div className="h-full flex flex-col bg-[#f5f5f7]">
      {/* Top Toolbar */}
      <header className="wails-drag h-12 shrink-0 px-6 border-b border-black/[0.06] bg-white/75 backdrop-blur-xl flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-[14px] font-semibold text-zinc-900">Scan</h1>
          {sessionId && pages.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#007AFF]/10 text-[#0066D6] truncate">
              <Layers className="w-3 h-3 shrink-0" />
              Session {sessionId} · {pages.length}{" "}
              {pages.length === 1 ? "page" : "pages"}
            </span>
          )}
        </div>

        <div className="wails-nodrag flex items-center gap-2 shrink-0">
          {pages.length > 0 && (
            <>
              <button
                type="button"
                disabled={isScanning}
                onClick={onEnhanceSession}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.1] text-[12px] font-medium text-zinc-700 shadow-2xs transition-colors disabled:opacity-50 flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#007AFF]" />
                Enhance
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={onExportSession}
                className="px-3 py-1.5 rounded-lg bg-[#007AFF] hover:bg-[#0066D6] text-white text-[12px] font-medium shadow-2xs transition-colors disabled:opacity-50 flex items-center gap-1.5"
              >
                <FileStack className="w-3.5 h-3.5" />
                Export PDF
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={handleFinishSession}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.1] text-[12px] font-medium text-zinc-700 shadow-2xs transition-colors disabled:opacity-50"
              >
                Finish Session
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex">
        {/* Left Controls Inspector */}
        <section className="w-80 shrink-0 h-full overflow-y-auto border-r border-black/[0.07] bg-white/70 p-5 flex flex-col gap-5">
          {/* Device Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="scanner-select"
                className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500"
              >
                Scanner Device
              </label>
              <button
                type="button"
                onClick={discoverScanners}
                disabled={isDiscovering || isScanning}
                title="Refresh connected scanners"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#007AFF] hover:text-[#0055B8] disabled:opacity-50 transition-colors"
              >
                <RefreshCw
                  className={`w-3 h-3 ${isDiscovering ? "animate-spin" : ""}`}
                />
                {isDiscovering ? "Scanning..." : "Refresh"}
              </button>
            </div>

            <select
              id="scanner-select"
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              disabled={isDiscovering || isScanning || devices.length === 0}
              className="w-full rounded-lg bg-white border border-black/[0.12] px-3 py-2 text-[13px] text-zinc-900 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40 focus:border-[#007AFF] disabled:bg-zinc-100 disabled:text-zinc-400"
            >
              {devices.length === 0 ? (
                <option value="">
                  {isDiscovering
                    ? "Discovering scanners..."
                    : "No scanners detected"}
                </option>
              ) : (
                devices.map((dev) => (
                  <option key={dev.id} value={dev.id}>
                    {dev.vendor} {dev.model}
                  </option>
                ))
              )}
            </select>

            {selectedDeviceId && (
              <p
                className="text-[11px] text-zinc-400 truncate"
                title={selectedDeviceId}
              >
                ID: {selectedDeviceId}
              </p>
            )}

            {discoveryError && (
              <div className="rounded-lg bg-red-50 border border-red-200/80 px-2.5 py-2 text-[11px] text-red-700 flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="leading-snug">{discoveryError}</span>
              </div>
            )}
          </div>

          <hr className="border-black/[0.06]" />

          {/* Color Mode */}
          <div className="space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Color Mode
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-black/[0.05]">
              {MODES.map((m) => {
                const active = mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={isScanning}
                    onClick={() => setMode(m)}
                    className={`py-1.5 rounded-md text-[12px] font-medium transition-all disabled:opacity-50 ${
                      active
                        ? "bg-white text-zinc-900 shadow-xs"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Resolution (75, 150, 300, 600 DPI — no 200 DPI) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Resolution
              </span>
              <span className="text-[11px] font-medium text-zinc-400">
                {resolution} DPI
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-black/[0.05]">
              {RESOLUTIONS.map((dpi) => {
                const active = resolution === dpi;
                return (
                  <button
                    key={dpi}
                    type="button"
                    disabled={isScanning}
                    onClick={() => setResolution(dpi)}
                    className={`py-1.5 rounded-md text-[12px] font-medium transition-all disabled:opacity-50 ${
                      active
                        ? "bg-white text-zinc-900 shadow-xs"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    {dpi}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Paper Size */}
          <div className="space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Paper Size
            </span>
            <div className="space-y-1.5">
              {PAPER_SIZES.map((spec) => {
                const active = paperSize === spec.key;
                return (
                  <button
                    key={spec.key}
                    type="button"
                    disabled={isScanning}
                    onClick={() => setPaperSize(spec.key)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-all disabled:opacity-50 ${
                      active
                        ? "bg-[#007AFF]/[0.07] border-[#007AFF]/50 text-[#0055B8]"
                        : "bg-white border-black/[0.08] text-zinc-700 hover:border-black/[0.16]"
                    }`}
                  >
                    <span className="text-[12.5px] font-medium">
                      {spec.label}
                    </span>
                    <span
                      className={`text-[11px] ${
                        active ? "text-[#0066D6]/80" : "text-zinc-400"
                      }`}
                    >
                      {spec.dimensions}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Progress / Action Footer */}
          <div className="mt-auto pt-3 space-y-3">
            {isScanning && (
              <div className="rounded-xl bg-[#f5f5f7] border border-black/[0.07] p-3 space-y-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-zinc-700 flex items-center gap-1.5 truncate">
                    <Loader2 className="w-3.5 h-3.5 text-[#007AFF] animate-spin shrink-0" />
                    <span className="truncate">
                      {progressStatus || "Scanning..."}
                    </span>
                  </span>
                  <span className="font-semibold text-zinc-900 tabular-nums shrink-0 ml-2">
                    {Math.round(progressPercent)}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-black/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#007AFF] transition-all duration-200 ease-out"
                    style={{ width: `${Math.max(4, progressPercent)}%` }}
                  />
                </div>
              </div>
            )}

            {scanError && (
              <div className="rounded-lg bg-red-50 border border-red-200/80 px-3 py-2 text-[12px] text-red-700 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-snug break-words">{scanError}</span>
              </div>
            )}

            {isScanning ? (
              <button
                type="button"
                onClick={handleCancel}
                className="w-full py-2.5 px-4 rounded-xl bg-red-500 hover:bg-red-600 active:bg-red-700 text-white text-[13px] font-medium shadow-xs transition-colors flex items-center justify-center gap-2"
              >
                <X className="w-4 h-4" />
                Cancel Scan
              </button>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleScan}
                  disabled={!selectedDeviceId || isDiscovering}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] active:bg-[#0055B8] disabled:bg-zinc-300 disabled:text-zinc-500 text-white text-[13px] font-medium shadow-xs transition-colors flex items-center justify-center gap-2"
                >
                  {pages.length > 0 ? (
                    <>
                      <Plus className="w-4 h-4" />
                      Scan Another Page
                    </>
                  ) : (
                    <>
                      <ScanLine className="w-4 h-4" />
                      Scan Page
                    </>
                  )}
                </button>

                {pages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleFinishSession}
                    className="w-full py-2 px-4 rounded-xl bg-white hover:bg-zinc-50 border border-black/[0.1] text-zinc-700 text-[12.5px] font-medium transition-colors flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Finish Session ({pages.length}{" "}
                    {pages.length === 1 ? "page" : "pages"})
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right Preview & Multi-Page Session Stage */}
        <section className="flex-1 min-w-0 h-full flex flex-col bg-[#ededf0]/60">
          {/* Session Finished Confirmation Banner */}
          {finishedBanner && (
            <div className="mx-6 mt-4 rounded-xl bg-emerald-50 border border-emerald-200/80 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold text-emerald-900">
                    Session saved ({finishedBanner.pageCount}{" "}
                    {finishedBanner.pageCount === 1 ? "page" : "pages"})
                  </div>
                  <div className="text-[11px] text-emerald-700 truncate">
                    ~/Pictures/CanonGSeriesDesk/sessions/
                    {finishedBanner.sessionId}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFinishedBanner(null)}
                className="p-1 rounded-md text-emerald-700 hover:bg-emerald-100 transition-colors"
                aria-label="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Main Preview Area */}
          <div className="flex-1 min-h-0 p-6 flex items-center justify-center relative overflow-hidden">
            {activePage ? (
              <div className="h-full w-full flex flex-col items-center justify-center gap-3">
                <div className="flex-1 min-h-0 flex items-center justify-center w-full">
                  <img
                    src={activePage.previewUrl}
                    alt={`Scanned page ${activePage.pageNumber}`}
                    className="max-h-full max-w-full object-contain rounded-lg shadow-md border border-black/[0.08] bg-white"
                  />
                </div>
                <div className="shrink-0 flex items-center gap-3 text-[11.5px] text-zinc-500 bg-white/80 backdrop-blur-md border border-black/[0.06] rounded-full px-3.5 py-1 shadow-2xs">
                  <span className="font-semibold text-zinc-800">
                    Page {activePage.pageNumber}
                  </span>
                  <span>·</span>
                  <span>{activePage.mode}</span>
                  <span>·</span>
                  <span>{activePage.resolution} DPI</span>
                  <span>·</span>
                  <span>{activePage.paperSizeLabel}</span>
                </div>
              </div>
            ) : (
              <div className="text-center max-w-sm">
                <div className="w-16 h-16 rounded-2xl bg-white border border-black/[0.07] shadow-xs flex items-center justify-center mx-auto mb-4">
                  <FileImage className="w-7 h-7 text-zinc-400" />
                </div>
                <h2 className="text-[15px] font-semibold text-zinc-800">
                  Ready to Scan
                </h2>
                <p className="text-[12.5px] text-zinc-500 mt-1.5 leading-relaxed">
                  Place a document on the flatbed glass, verify your resolution
                  and paper size on the left, then click{" "}
                  <span className="font-medium text-zinc-700">Scan Page</span>.
                </p>
              </div>
            )}

            {/* Frosted Scanning Overlay */}
            {isScanning && (
              <div className="absolute inset-0 bg-white/65 backdrop-blur-sm flex items-center justify-center p-6">
                <div className="w-72 rounded-2xl bg-white border border-black/[0.08] shadow-lg p-5 text-center space-y-3">
                  <div className="w-10 h-10 rounded-xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center mx-auto">
                    <Loader2 className="w-5 h-5 animate-spin" />
                  </div>
                  <div>
                    <div className="text-[13.5px] font-semibold text-zinc-900">
                      Scanning Page {pages.length + 1}
                    </div>
                    <div className="text-[12px] text-zinc-500 mt-0.5">
                      {progressStatus || "Working..."}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#007AFF] transition-all duration-200 ease-out"
                        style={{ width: `${Math.max(4, progressPercent)}%` }}
                      />
                    </div>
                    <div className="text-[11px] font-medium text-zinc-400 tabular-nums">
                      {Math.round(progressPercent)}%
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Multi-Page Session Thumbnail Strip */}
          {pages.length > 0 && (
            <div className="shrink-0 border-t border-black/[0.07] bg-white/80 backdrop-blur-xl px-5 py-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Current Session ({pages.length}{" "}
                  {pages.length === 1 ? "page" : "pages"})
                </span>
                <span className="text-[11px] text-zinc-400">
                  Click a thumbnail to inspect
                </span>
              </div>
              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                {pages.map((page, idx) => {
                  const isSelected = idx === selectedPageIdx;
                  return (
                    <button
                      key={`${page.sessionId}-${page.pageNumber}`}
                      type="button"
                      onClick={() => setSelectedPageIdx(idx)}
                      className={`group shrink-0 flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-all ${
                        isSelected
                          ? "bg-[#007AFF]/10 border-[#007AFF] shadow-2xs"
                          : "bg-white border-black/[0.08] hover:border-black/[0.2]"
                      }`}
                    >
                      <div className="w-16 h-20 rounded-md overflow-hidden bg-zinc-100 flex items-center justify-center">
                        <img
                          src={page.previewUrl}
                          alt={`Page ${page.pageNumber}`}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <span
                        className={`text-[10.5px] font-medium ${
                          isSelected ? "text-[#0066D6]" : "text-zinc-600"
                        }`}
                      >
                        Page {page.pageNumber}
                      </span>
                    </button>
                  );
                })}

                {/* Quick "Scan Another Page" tile */}
                <button
                  type="button"
                  disabled={isScanning || !selectedDeviceId}
                  onClick={handleScan}
                  className="shrink-0 w-[78px] h-[106px] rounded-xl border border-dashed border-black/[0.18] hover:border-[#007AFF] hover:bg-[#007AFF]/[0.04] disabled:opacity-40 flex flex-col items-center justify-center gap-1.5 text-zinc-500 hover:text-[#007AFF] transition-colors"
                >
                  <Plus className="w-4.5 h-4.5" />
                  <span className="text-[10.5px] font-medium leading-tight text-center px-1">
                    Add Page
                  </span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
