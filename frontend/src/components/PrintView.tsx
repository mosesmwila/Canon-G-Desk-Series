import React, { useState, useEffect, useCallback } from "react";
import {
  Printer as PrinterIcon,
  RefreshCw,
  FileText,
  FolderOpen,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Clock,
  Minus,
  Plus,
  Send,
} from "lucide-react";
import { DocumentsApp, PrinterApp } from "../../bindings/changeme";
import type {
  Printer,
  PrintJob,
  PrintJobResult,
} from "../../bindings/changeme/internal/printer";
import type { DocumentItem } from "../../bindings/changeme/internal/documents";

interface PrintViewProps {
  initialFilePath?: string;
  onClearInitialFile?: () => void;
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

function baseName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

function statusPillClasses(status: string): string {
  switch (status) {
    case "idle":
      return "bg-emerald-500/12 text-emerald-700 border-emerald-500/20";
    case "printing":
      return "bg-[#007AFF]/12 text-[#0066D6] border-[#007AFF]/20";
    case "disabled":
      return "bg-red-500/12 text-red-700 border-red-500/20";
    default:
      return "bg-zinc-200/70 text-zinc-600 border-zinc-300/60";
  }
}

export const PrintView: React.FC<PrintViewProps> = ({
  initialFilePath = "",
  onClearInitialFile,
}) => {
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [selectedQueue, setSelectedQueue] = useState<string>("");
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [workspacePDFs, setWorkspacePDFs] = useState<DocumentItem[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

  const [filePath, setFilePath] = useState<string>(initialFilePath);
  const [copies, setCopies] = useState<number>(1);
  const [media, setMedia] = useState<"A4" | "Letter">("A4");
  const [selectedColorVal, setSelectedColorVal] = useState<string>("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const [lastJob, setLastJob] = useState<PrintJobResult | null>(null);

  useEffect(() => {
    if (initialFilePath) {
      setFilePath(initialFilePath);
      onClearInitialFile?.();
    }
  }, [initialFilePath, onClearInitialFile]);

  const refreshCupsAndDocs = useCallback(async () => {
    setIsRefreshing(true);
    setDiscoveryError(null);
    try {
      const [foundPrinters, activeJobs, docItems] = await Promise.all([
        PrinterApp.DiscoverPrinters(),
        PrinterApp.GetActiveJobs(),
        DocumentsApp.ListItems("").catch(() => [] as DocumentItem[]),
      ]);

      const list = foundPrinters ?? [];
      setPrinters(list);
      setJobs(activeJobs ?? []);
      setWorkspacePDFs((docItems ?? []).filter((d) => d.kind === "pdf"));

      setSelectedQueue((prev) => {
        if (prev && list.some((p) => p.name === prev)) return prev;
        const def = list.find((p) => p.isDefault);
        return def ? def.name : list[0]?.name ?? "";
      });
    } catch (err: any) {
      setDiscoveryError(
        err?.message || String(err) || "Failed to query CUPS printers."
      );
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refreshCupsAndDocs();
  }, [refreshCupsAndDocs]);

  const activePrinter = printers.find((p) => p.name === selectedQueue) ?? null;
  const advertisedColorModes = activePrinter?.colorModes ?? [];

  // Keep selected color mode aligned with the active printer's advertised options
  useEffect(() => {
    if (advertisedColorModes.length === 0) {
      setSelectedColorVal("");
      return;
    }
    const def =
      advertisedColorModes.find((m) => m.isDefault) ?? advertisedColorModes[0];
    setSelectedColorVal(def.value);
  }, [selectedQueue, advertisedColorModes.length]);

  const handlePickFile = async () => {
    setPrintError(null);
    try {
      const picked = await PrinterApp.PickPrintableFileDialog();
      if (picked) {
        setFilePath(picked);
      }
    } catch (err: any) {
      setPrintError(err?.message || String(err));
    }
  };

  const handlePrint = async () => {
    if (!selectedQueue || !filePath || isSubmitting) return;
    setIsSubmitting(true);
    setPrintError(null);
    setLastJob(null);

    const colorOpt = advertisedColorModes.find(
      (m) => m.value === selectedColorVal
    );

    try {
      const res = await PrinterApp.SubmitPrintJob({
        queue: selectedQueue,
        filePath,
        copies,
        media,
        colorOptionKey: colorOpt?.optionKey ?? "",
        colorOptionValue: colorOpt?.value ?? "",
      });
      if (res) {
        setLastJob(res);
      }
      // Refresh active jobs right after submitting
      const updatedJobs = await PrinterApp.GetActiveJobs();
      setJobs(updatedJobs ?? []);
    } catch (err: any) {
      setPrintError(err?.message || String(err) || "Failed to submit print job.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#f5f5f7]">
      {/* Top Toolbar */}
      <header className="wails-drag h-12 shrink-0 px-6 border-b border-black/[0.06] bg-white/75 backdrop-blur-xl flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="text-[14px] font-semibold text-zinc-900">Print</h1>
          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-500">
            Read-only CUPS
          </span>
        </div>

        <button
          type="button"
          onClick={refreshCupsAndDocs}
          disabled={isRefreshing}
          className="wails-nodrag inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-zinc-50 border border-black/[0.1] text-[12px] font-medium text-zinc-700 transition-colors"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
          />
          Refresh CUPS
        </button>
      </header>

      {/* Split Layout */}
      <div className="flex-1 min-h-0 flex">
        {/* Left: Printers & Active CUPS Queue */}
        <section className="w-88 shrink-0 h-full overflow-y-auto border-r border-black/[0.07] bg-white/70 p-5 flex flex-col gap-5">
          <div className="space-y-2.5">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              CUPS Printers ({printers.length})
            </span>

            {discoveryError && (
              <div className="rounded-lg bg-red-50 border border-red-200/80 px-3 py-2 text-[11.5px] text-red-700 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{discoveryError}</span>
              </div>
            )}

            {printers.length === 0 && !isRefreshing ? (
              <div className="rounded-xl border border-dashed border-black/[0.14] p-4 text-center text-[12px] text-zinc-500">
                No CUPS printers found.
              </div>
            ) : (
              <div className="space-y-2">
                {printers.map((p) => {
                  const active = p.name === selectedQueue;
                  return (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => setSelectedQueue(p.name)}
                      className={`w-full text-left rounded-xl border p-3 transition-all ${
                        active
                          ? "bg-[#007AFF]/[0.07] border-[#007AFF]/50 shadow-2xs"
                          : "bg-white border-black/[0.08] hover:border-black/[0.16]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <PrinterIcon
                            className={`w-4 h-4 shrink-0 ${
                              active ? "text-[#007AFF]" : "text-zinc-500"
                            }`}
                          />
                          <span className="text-[13px] font-semibold text-zinc-900 truncate">
                            {p.name}
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border shrink-0 ${statusPillClasses(
                            p.status
                          )}`}
                        >
                          {p.status}
                        </span>
                      </div>
                      {p.deviceUri && (
                        <div
                          className="text-[10.5px] font-mono text-zinc-400 mt-1.5 truncate"
                          title={p.deviceUri}
                        >
                          {p.deviceUri}
                        </div>
                      )}
                      {p.isDefault && (
                        <div className="mt-1.5 inline-block text-[10px] font-medium text-[#0066D6] bg-[#007AFF]/10 px-1.5 py-0.5 rounded">
                          System Default
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <hr className="border-black/[0.06]" />

          {/* Active CUPS Jobs */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Active Queue ({jobs.length})
              </span>
              <span className="text-[10.5px] text-zinc-400">lpstat -o</span>
            </div>

            {jobs.length === 0 ? (
              <div className="rounded-xl bg-[#f5f5f7] border border-black/[0.06] px-3 py-4 text-center text-[12px] text-zinc-500">
                No active print jobs in queue.
              </div>
            ) : (
              <div className="space-y-2">
                {jobs.map((job) => (
                  <div
                    key={job.id}
                    className="rounded-xl bg-[#f5f5f7] border border-black/[0.06] p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-zinc-800 truncate">
                        {job.id}
                      </span>
                      <span className="text-[11px] text-zinc-500 tabular-nums shrink-0">
                        {formatBytes(job.sizeBytes)}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-500 flex items-center gap-1.5">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {job.owner} · {job.submitted}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Print Job Composer */}
        <section className="flex-1 min-w-0 h-full overflow-y-auto p-7">
          <div className="max-w-xl mx-auto space-y-5">
            {/* Document Picker */}
            <div className="rounded-2xl bg-white border border-black/[0.07] shadow-xs p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[14px] font-semibold text-zinc-900">
                    Document to Print
                  </h2>
                  <p className="text-[12px] text-zinc-500 mt-0.5">
                    Select any PDF or image, or choose an exported PDF from your
                    workspace.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handlePickFile}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-[#007AFF]/10 hover:bg-[#007AFF]/15 text-[#0066D6] text-[12px] font-medium transition-colors flex items-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Browse...
                </button>
              </div>

              {filePath ? (
                <div className="rounded-xl bg-[#f5f5f7] border border-black/[0.07] px-3.5 py-3 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-white border border-black/[0.08] flex items-center justify-center shrink-0">
                    <FileText className="w-4.5 h-4.5 text-[#007AFF]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-zinc-900 truncate">
                      {baseName(filePath)}
                    </div>
                    <div
                      className="text-[11px] text-zinc-500 truncate"
                      title={filePath}
                    >
                      {filePath}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-black/[0.15] py-7 text-center text-[12.5px] text-zinc-400">
                  No file selected yet
                </div>
              )}

              {workspacePDFs.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Recent Workspace PDFs
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {workspacePDFs.slice(0, 6).map((doc) => {
                      const active = doc.path === filePath;
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => setFilePath(doc.path)}
                          className={`px-2.5 py-1 rounded-lg border text-[11.5px] font-medium transition-colors truncate max-w-[220px] ${
                            active
                              ? "bg-[#007AFF]/10 border-[#007AFF]/40 text-[#0066D6]"
                              : "bg-white border-black/[0.08] text-zinc-700 hover:border-black/[0.18]"
                          }`}
                        >
                          {doc.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Print Options */}
            <div className="rounded-2xl bg-white border border-black/[0.07] shadow-xs p-5 space-y-4">
              <h2 className="text-[14px] font-semibold text-zinc-900">
                Print Settings
              </h2>

              <div className="grid grid-cols-2 gap-4">
                {/* Copies */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Copies
                  </span>
                  <div className="inline-flex items-center rounded-lg border border-black/[0.1] bg-[#f5f5f7] p-0.5">
                    <button
                      type="button"
                      onClick={() => setCopies((c) => Math.max(1, c - 1))}
                      className="p-1.5 rounded-md hover:bg-white text-zinc-700 transition-colors"
                      aria-label="Decrease copies"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-10 text-center text-[13px] font-semibold text-zinc-900 tabular-nums">
                      {copies}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCopies((c) => Math.min(99, c + 1))}
                      className="p-1.5 rounded-md hover:bg-white text-zinc-700 transition-colors"
                      aria-label="Increase copies"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Paper Size */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Media Size
                  </span>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-black/[0.05]">
                    {(["A4", "Letter"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMedia(m)}
                        className={`py-1 rounded-md text-[12px] font-medium transition-all ${
                          media === m
                            ? "bg-white text-zinc-900 shadow-2xs"
                            : "text-zinc-600 hover:text-zinc-900"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Advertised CUPS Color / Grayscale Mode (only shown when advertised by queue) */}
              {advertisedColorModes.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Output Mode (Advertised by CUPS)
                    </span>
                    <span className="text-[10.5px] font-mono text-zinc-400">
                      {advertisedColorModes[0].optionKey}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {advertisedColorModes.map((opt) => {
                      const active = selectedColorVal === opt.value;
                      return (
                        <button
                          key={`${opt.optionKey}-${opt.value}`}
                          type="button"
                          onClick={() => setSelectedColorVal(opt.value)}
                          className={`px-3 py-1.5 rounded-lg border text-[12px] font-medium transition-all ${
                            active
                              ? "bg-[#007AFF]/[0.08] border-[#007AFF]/50 text-[#0055B8]"
                              : "bg-white border-black/[0.08] text-zinc-700 hover:border-black/[0.18]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {printError && (
                <div className="rounded-lg bg-red-50 border border-red-200/80 px-3 py-2 text-[12px] text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{printError}</span>
                </div>
              )}

              {lastJob && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 px-3.5 py-2.5 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold text-emerald-900">
                      Print job submitted
                      {lastJob.jobId ? ` (${lastJob.jobId})` : ""}
                    </div>
                    <div className="text-[11px] text-emerald-700 truncate">
                      {lastJob.rawOutput || `Sent to ${lastJob.queue}`}
                    </div>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={
                  !selectedQueue ||
                  !filePath ||
                  isSubmitting ||
                  activePrinter?.status === "disabled"
                }
                onClick={handlePrint}
                className="w-full py-2.5 px-4 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] active:bg-[#0055B8] disabled:bg-zinc-300 disabled:text-zinc-500 text-white text-[13px] font-medium shadow-xs transition-colors flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Sending to {selectedQueue}...
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    Print to {selectedQueue || "Printer"}
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
