import React from "react";
import { ScanLine, FolderOpen, FileStack, Printer, ArrowRight } from "lucide-react";
import type { NavSection } from "./Sidebar";

interface HomeViewProps {
  onNavigate: (section: NavSection) => void;
  sessionPageCount: number;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onNavigate,
  sessionPageCount,
}) => {
  const quickActions: {
    id: NavSection;
    title: string;
    description: string;
    icon: React.FC<{ className?: string }>;
    accent: string;
    ready?: boolean;
  }[] = [
    {
      id: "scan",
      title: "Flatbed Scan",
      description:
        "Discover your Canon G-Series scanner, choose DPI & paper size, and capture multi-page lossless PNGs.",
      icon: ScanLine,
      accent: "bg-[#007AFF]/10 text-[#007AFF]",
      ready: true,
    },
    {
      id: "documents",
      title: "Documents & Enhance",
      description:
        "Clean shadows, brighten paper, preserve stamps, and compare Before/After non-destructively.",
      icon: FolderOpen,
      accent: "bg-amber-500/10 text-amber-600",
      ready: true,
    },
    {
      id: "pdf-tools",
      title: "PDF Tools",
      description:
        "Reorder, rotate, and export scanned pages into email-friendly compressed PDFs or merge existing PDFs.",
      icon: FileStack,
      accent: "bg-purple-500/10 text-purple-600",
      ready: true,
    },
    {
      id: "print",
      title: "Print",
      description: "Send documents directly to your Canon G-Series printer.",
      icon: Printer,
      accent: "bg-emerald-500/10 text-emerald-600",
    },
  ];

  return (
    <div className="h-full flex flex-col bg-[#f5f5f7]">
      <header className="wails-drag h-12 shrink-0 px-6 border-b border-black/[0.06] bg-white/70 backdrop-blur-xl flex items-center justify-between">
        <h1 className="text-[14px] font-semibold text-zinc-900">Home</h1>
        {sessionPageCount > 0 && (
          <button
            type="button"
            onClick={() => onNavigate("scan")}
            className="wails-nodrag text-[12px] font-medium text-[#007AFF] hover:underline flex items-center gap-1"
          >
            Resume active scan ({sessionPageCount}{" "}
            {sessionPageCount === 1 ? "page" : "pages"})
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto p-8">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="rounded-2xl bg-white border border-black/[0.06] shadow-xs p-6 flex items-center justify-between gap-6">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-zinc-900">
                Welcome to Canon G-Desk
              </h2>
              <p className="text-[13px] text-zinc-500 mt-1 max-w-lg leading-relaxed">
                Fast, native macOS flatbed scanning and document workflows built
                for Canon PIXMA G-Series printers.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("scan")}
              className="shrink-0 px-4 py-2 rounded-lg bg-[#007AFF] hover:bg-[#0066D6] active:bg-[#0055B8] text-white text-[13px] font-medium shadow-xs transition-colors flex items-center gap-2"
            >
              <ScanLine className="w-4 h-4" />
              Start Scanning
            </button>
          </div>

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
                    {item.ready ? (
                      <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700">
                        Ready
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium uppercase tracking-wide px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-500">
                        Coming Soon
                      </span>
                    )}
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
