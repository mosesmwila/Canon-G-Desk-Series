import React from "react";
import { FolderOpen, FileStack, Printer, Settings } from "lucide-react";

interface PlaceholderViewProps {
  title: string;
  subtitle: string;
  section: "documents" | "pdf-tools" | "print" | "settings";
}

const ICONS = {
  documents: FolderOpen,
  "pdf-tools": FileStack,
  print: Printer,
  settings: Settings,
};

export const PlaceholderView: React.FC<PlaceholderViewProps> = ({
  title,
  subtitle,
  section,
}) => {
  const Icon = ICONS[section];

  return (
    <div className="h-full flex flex-col bg-[#f5f5f7]">
      <header className="wails-drag h-12 shrink-0 px-6 border-b border-black/[0.06] bg-white/70 backdrop-blur-xl flex items-center">
        <h1 className="text-[14px] font-semibold text-zinc-900">{title}</h1>
      </header>
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="max-w-sm text-center">
          <div className="w-12 h-12 rounded-2xl bg-white border border-black/[0.06] shadow-xs flex items-center justify-center mx-auto mb-4">
            <Icon className="w-5 h-5 text-zinc-400" />
          </div>
          <h2 className="text-[15px] font-semibold text-zinc-800">{title}</h2>
          <p className="text-[13px] text-zinc-500 mt-1.5 leading-relaxed">
            {subtitle}
          </p>
        </div>
      </div>
    </div>
  );
};
