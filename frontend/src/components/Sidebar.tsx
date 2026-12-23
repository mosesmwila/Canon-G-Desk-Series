import React from "react";
import {
  Home,
  ScanLine,
  FolderOpen,
  FileStack,
  Printer,
  Settings,
} from "lucide-react";

export type NavSection =
  | "home"
  | "scan"
  | "documents"
  | "pdf-tools"
  | "print"
  | "settings";

interface SidebarProps {
  active: NavSection;
  onSelect: (section: NavSection) => void;
  sessionPageCount: number;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: "home", label: "Home", icon: Home },
  { id: "scan", label: "Scan", icon: ScanLine },
  { id: "documents", label: "Documents", icon: FolderOpen },
  { id: "pdf-tools", label: "PDF Tools", icon: FileStack },
  { id: "print", label: "Print", icon: Printer },
  { id: "settings", label: "Settings", icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  active,
  onSelect,
  sessionPageCount,
}) => {
  return (
    <aside className="w-56 shrink-0 h-full bg-[#ececf0]/85 backdrop-blur-2xl border-r border-black/[0.08] flex flex-col">
      {/* Top draggable titlebar area with clearance for macOS traffic lights */}
      <div className="wails-drag pt-10 pb-3 px-4 flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#007AFF] to-[#0051D5] flex items-center justify-center shadow-xs shrink-0">
          <ScanLine className="w-4 h-4 text-white" />
        </div>
        <div className="min-w-0">
          <div className="text-[13px] font-semibold tracking-tight text-zinc-900 leading-tight truncate">
            Canon G-Desk
          </div>
          <div className="text-[10px] font-medium text-zinc-500 leading-tight">
            macOS Workstation
          </div>
        </div>
      </div>

      {/* Navigation list */}
      <nav className="flex-1 px-2.5 py-2 space-y-0.5 overflow-y-auto">
        <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          Workspace
        </div>
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(id)}
              className={`wails-nodrag w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-default ${
                isActive
                  ? "bg-[#007AFF]/12 text-[#0066D6] font-medium"
                  : "text-zinc-700 hover:bg-black/[0.05] font-normal"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className={`w-4 h-4 ${
                    isActive ? "text-[#007AFF]" : "text-zinc-500"
                  }`}
                />
                <span>{label}</span>
              </span>
              {id === "scan" && sessionPageCount > 0 && (
                <span className="text-[11px] font-semibold px-1.5 py-0.2 rounded-full bg-[#007AFF] text-white">
                  {sessionPageCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer hardware hint */}
      <div className="p-3 border-t border-black/[0.06]">
        <div className="rounded-lg bg-white/60 border border-black/[0.06] px-2.5 py-2">
          <div className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
            <span className="text-[11px] font-medium text-zinc-700 truncate">
              SANE Flatbed Engine
            </span>
          </div>
          <p className="text-[10px] text-zinc-400 mt-0.5 leading-snug">
            Lossless PNG · Multi-page ready
          </p>
        </div>
      </div>
    </aside>
  );
};
