import { useState, useCallback } from "react";
import { Sidebar, type NavSection } from "./components/Sidebar";
import { HomeView } from "./components/HomeView";
import { ScanView, type ScannedPage } from "./components/ScanView";
import { PdfToolsView } from "./components/PdfToolsView";
import { PlaceholderView } from "./components/PlaceholderView";

function App() {
  const [activeSection, setActiveSection] = useState<NavSection>("scan");
  const [sessionId, setSessionId] = useState<string>("");
  const [scannedPages, setScannedPages] = useState<ScannedPage[]>([]);

  const handleAddPage = useCallback((page: ScannedPage) => {
    setSessionId((prev) => prev || page.sessionId);
    setScannedPages((prev) => [...prev, page]);
  }, []);

  const handleFinishSession = useCallback(() => {
    const summary = {
      sessionId,
      pageCount: scannedPages.length,
    };
    setSessionId("");
    setScannedPages([]);
    return summary;
  }, [sessionId, scannedPages.length]);

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-[#f5f5f7] text-zinc-900">
      <Sidebar
        active={activeSection}
        onSelect={setActiveSection}
        sessionPageCount={scannedPages.length}
      />

      <main className="flex-1 min-w-0 h-full overflow-hidden">
        {activeSection === "home" && (
          <HomeView
            onNavigate={setActiveSection}
            sessionPageCount={scannedPages.length}
          />
        )}

        {activeSection === "scan" && (
          <ScanView
            sessionId={sessionId}
            pages={scannedPages}
            onAddPage={handleAddPage}
            onFinishSession={handleFinishSession}
            onExportSession={() => setActiveSection("pdf-tools")}
          />
        )}

        {activeSection === "documents" && (
          <PlaceholderView
            section="documents"
            title="Documents"
            subtitle="Browse past scan sessions stored in ~/Pictures/CanonGSeriesDesk/sessions and manage saved files. Coming in the next phase."
          />
        )}

        {activeSection === "pdf-tools" && (
          <PdfToolsView
            activeSessionId={sessionId}
            activeSessionPages={scannedPages}
            onGoToScan={() => setActiveSection("scan")}
          />
        )}

        {activeSection === "print" && (
          <PlaceholderView
            section="print"
            title="Print"
            subtitle="Print documents directly to your Canon G-Series printer with native macOS options. Coming in the next phase."
          />
        )}

        {activeSection === "settings" && (
          <PlaceholderView
            section="settings"
            title="Settings"
            subtitle="Configure default scan output folders, naming templates, and hardware preferences. Coming in the next phase."
          />
        )}
      </main>
    </div>
  );
}

export default App;
