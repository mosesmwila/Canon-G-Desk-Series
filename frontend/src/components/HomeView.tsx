import React, { useState, useEffect, useCallback } from "react";
import {
  ScanLine,
  FolderOpen,
  FileStack,
  Printer as PrinterIcon,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { DocumentsApp, PrinterApp, ScannerApp } from "../../bindings/changeme";
import type { Device } from "../../bindings/changeme/internal/scanner";
import type { Printer, PrintJob } from "../../bindings/changeme/internal/printer";
import type { DocumentItem } from "../../bindings/changeme/internal/documents";
import type { NavSection } from "./Sidebar";

interface HomeViewProps {
  onNavigate: (section: NavSection) => void;
  sessionPageCount: number;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onNavigate,
  sessionPageCount,
}) => {
  const [scanners, setScanners] = useState<Device[]>([]);
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [activeJobs, setActiveJobs] = useState<PrintJob[]>([]);
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadLiveStatus = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [foundScanners, foundPrinters, jobs, items] = await Promise.all([
        ScannerApp.DiscoverScanners().catch(() => [] as Device[]),
        PrinterApp.DiscoverPrinters().catch(() => [] as Printer[]),
        PrinterApp.GetActiveJobs().catch(() => [] as PrintJob[]),
        DocumentsApp.ListItems("").catch(() => [] as DocumentItem[]),
      ]);
      setScanners(foundScanners ?? []);
      setPrinters(foundPrinters ?? []);
      setActiveJobs(jobs ?? []);
      setDocs(items ?? []);
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadLiveStatus();
  }, [loadLiveStatus]);

  const primaryPrinter =
    printers.find((p) => p.isDefault) ?? printers[0] ?? null;
  const sessionCount = docs.filter((d) => d.kind === "session").length;
  const pdfCount = docs.filter((d) => d.kind === "pdf").length;

  const quickActions: {
    id: NavSection;
    title: string;
    description: string;
    icon: React.FC<{ className?: string }>;
    accent: string;
  }[] = [
    {
      id: "scan",
      title: "Flatbed Scan",
      description:
        "Discover your Canon G-Series scanner, choose DPI & paper size, and capture multi-page lossless PNGs.",
      icon: ScanLine,
      accent: "bg-[#007AFF]/10 text-[#007AFF]",
    },
    {
      id: "documents",
      title: "Documents & Enhance",
      description:
        "Browse sessions & PDFs, rename/reveal in Finder, and enhance scans with Before/After comparison.",
      icon: FolderOpen,
      accent: "bg-amber-500/10 text-amber-600",
    },
    {
      id: "pdf-tools",
      title: "PDF Tools",
      description:
        "Reorder, rotate, and export scanned pages into email-friendly compressed PDFs or merge PDFs.",
      icon: FileStack,
      accent: "bg-purple-500/10 text-purple-600",
    },
    {
      id: "print",
      title: "Print",
      description:
        "Monitor CUPS printer status and submit PDFs or images directly to your Canon G-Series queue.",
      icon: PrinterIcon,
      accent: "bg-emerald-500/10 text-emerald-600",
    },
  ];

  return (
    <div className="h-full flex flex-col bg-[#f5f5f7]">
      <header className="wails-drag h-12 shrink-0 px-6 border-b border-black/[0.06] bg-white/75 backdrop-blur-xl flex items-center justify-between gap-4">
        <h1 className="text-[14px] font-semibold text-zinc-900">Home</h1>
        <div className="wails-nodrag flex items-center gap-3">
          {sessionPageCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate("scan")}
              className="text-[12px] font-medium text-[#007AFF] hover:underline flex items-center gap-1"
            >
              Resume active scan ({sessionPageCount}{" "}
              {sessionPageCount === 1 ? "page" : "pages"})
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={loadLiveStatus}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.1] text-[12px] font-medium text-zinc-700 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-8">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Hero with Quick Scan & Quick Print */}
          <div className="rounded-2xl bg-white border border-black/[0.06] shadow-xs p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-zinc-900">
                Canon G-Desk
              </h2>
              <p className="text-[13px] text-zinc-500 mt-1 max-w-lg leading-relaxed">
                Native macOS scanning, pure-Go document enhancement, smart PDF
                compression, and read-only CUPS printing.
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate("scan")}
                className="px-4 py-2 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] active:bg-[#0055B8] text-white text-[13px] font-medium shadow-xs transition-colors flex items-center gap-2"
              >
                <ScanLine className="w-4 h-4" />
                Quick Scan
              </button>
              <button
                type="button"
                onClick={() => onNavigate("print")}
                className="px-4 py-2 rounded-xl bg-white hover:bg-zinc-50 border border-black/[0.12] text-zinc-800 text-[13px] font-medium shadow-2xs transition-colors flex items-center gap-2"
              >
                <PrinterIcon className="w-4 h-4 text-emerald-600" />
                Quick Print
              </button>
            </div>
          </div>

          {/* Live Status Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Live Scanner Status */}
            <button
              type="button"
              onClick={() => onNavigate("scan")}
              className="text-left rounded-xl bg-white border border-black/[0.06] hover:border-black/[0.14] shadow-xs p-4 transition-all"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  SANE Scanner
                </span>
                <span
                  className={`w-2 h-2 rounded-full ${
                    scanners.length > 0 ? "bg-emerald-500" : "bg-zinc-300"
                  }`}
                />
              </div>
              <div className="text-[14px] font-semibold text-zinc-900 truncate">
                {scanners.length > 0
                  ? `${scanners[0].vendor} ${scanners[0].model}`
                  : isRefreshing
                    ? "Checking USB..."
                    : "No Scanner Connected"}
              </div>
              <div className="text-[11.5px] text-zinc-500 mt-1">
                {scanners.length > 0
                  ? `${scanners.length} device ready for flatbed capture`
                  : "Connect Canon G-Series via USB"}
              </div>
            </button>

            {/* Live CUPS Printer Status */}
            <button
              type="button"
              onClick={() => onNavigate("print")}
              className="text-left rounded-xl bg-white border border-black/[0.06] hover:border-black/[0.14] shadow-xs p-4 transition-all"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  CUPS Printer
                </span>
                <span
                  className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded-full ${
                    primaryPrinter?.status === "idle"
                      ? "bg-emerald-500/10 text-emerald-700"
                      : primaryPrinter?.status === "printing"
                        ? "bg-[#007AFF]/10 text-[#0066D6]"
                        : "bg-zinc-100 text-zinc-500"
                  }`}
                >
                  {primaryPrinter ? primaryPrinter.status : "none"}
                </span>
              </div>
              <div className="text-[14px] font-semibold text-zinc-900 truncate">
                {primaryPrinter
                  ? primaryPrinter.name
                  : isRefreshing
                    ? "Checking CUPS..."
                    : "No Printer Found"}
              </div>
              <div className="text-[11.5px] text-zinc-500 mt-1 truncate">
                {primaryPrinter
                  ? `${activeJobs.length} active ${
                      activeJobs.length === 1 ? "job" : "jobs"
                    } · ${primaryPrinter.deviceUri || "CUPS"}`
                  : "Check macOS Printers & Scanners"}
              </div>
            </button>

            {/* Local Workspace Summary */}
            <button
              type="button"
              onClick={() => onNavigate("documents")}
              className="text-left rounded-xl bg-white border border-black/[0.06] hover:border-black/[0.14] shadow-xs p-4 transition-all"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Documents Workspace
                </span>
                <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
              </div>
              <div className="text-[14px] font-semibold text-zinc-900">
                {sessionCount} {sessionCount === 1 ? "Session" : "Sessions"} ·{" "}
                {pdfCount} {pdfCount === 1 ? "PDF" : "PDFs"}
              </div>
              <div className="text-[11.5px] text-zinc-500 mt-1 truncate">
                ~/Pictures/CanonGSeriesDesk/
              </div>
            </button>
          </div>

          {/* Workspace Modules */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {quickActions.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="text-left rounded-xl bg-white border border-black/[0.06] hover:border-black/[0.14] shadow-xs p-4 transition-all group"
                >
                  <div className="flex items-center justify-between mb-3">
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center ${item.accent}`}
                    >
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700">
                      Ready
                    </span>
                  </div>
                  <div className="text-[14px] font-semibold text-zinc-900 group-hover:text-[#007AFF] transition-colors">
                    {item.title}
                  </div>
                  <p className="text-[12px] text-zinc-500 mt-1 leading-relaxed">
                    {item.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
