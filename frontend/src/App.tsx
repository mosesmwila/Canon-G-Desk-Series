import { useState, useCallback } from "react";
import { Sidebar, type NavSection } from "./components/Sidebar";
import { HomeView } from "./components/HomeView";
import { ScanView, type ScannedPage } from "./components/ScanView";
import { DocumentsView } from "./components/DocumentsView";
import { PdfToolsView } from "./components/PdfToolsView";
import { PrintView } from "./components/PrintView";
import { PlaceholderView } from "./components/PlaceholderView";

function App() {
  const [activeSection, setActiveSection] = useState<NavSection>("home");
  const [documentsSubTab, setDocumentsSubTab] = useState<"library" | "enhance">(
    "library"
  );
  const [pendingPrintFile, setPendingPrintFile] = useState<string>("");

  const [sessionId, setSessionId] = useState<string>("");
  const [scannedPages, setScannedPages] = useState<ScannedPage[]>([]);
  // Maps originalPath -> enhancedPath (inside session's enhanced/ subfolder)
  const [enhancedPaths, setEnhancedPaths] = useState<Record<string, string>>({});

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

  const handleEnhancedSaved = useCallback(
    (originalPath: string, enhancedPath: string | null) => {
      setEnhancedPaths((prev) => {
        const next = { ...prev };
        if (enhancedPath) {
          next[originalPath] = enhancedPath;
        } else {
          delete next[originalPath];
        }
        return next;
      });
    },
    []
  );

  const handleSidebarSelect = useCallback((section: NavSection) => {
    if (section === "documents") {
      setDocumentsSubTab("library");
    }
    setActiveSection(section);
  }, []);

  const handlePrintFile = useCallback((filePath: string) => {
    setPendingPrintFile(filePath);
    setActiveSection("print");
  }, []);

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-[#f5f5f7] text-zinc-900">
      <Sidebar
        active={activeSection}
        onSelect={handleSidebarSelect}
        sessionPageCount={scannedPages.length}
      />

      <main className="flex-1 min-w-0 h-full overflow-hidden">
        {activeSection === "home" && (
          <HomeView
            onNavigate={handleSidebarSelect}
            sessionPageCount={scannedPages.length}
          />
        )}

        {activeSection === "scan" && (
          <ScanView
            sessionId={sessionId}
            pages={scannedPages}
            onAddPage={handleAddPage}
            onFinishSession={handleFinishSession}
            onEnhanceSession={() => {
              setDocumentsSubTab("enhance");
              setActiveSection("documents");
            }}
            onExportSession={() => setActiveSection("pdf-tools")}
          />
        )}

        {activeSection === "documents" && (
          <DocumentsView
            activeSessionId={sessionId}
            activeSessionPages={scannedPages}
            enhancedPaths={enhancedPaths}
            initialSubTab={documentsSubTab}
            onEnhancedSaved={handleEnhancedSaved}
            onGoToScan={() => setActiveSection("scan")}
            onGoToPdfTools={() => setActiveSection("pdf-tools")}
            onPrintFile={handlePrintFile}
          />
        )}

        {activeSection === "pdf-tools" && (
          <PdfToolsView
            activeSessionId={sessionId}
            activeSessionPages={scannedPages}
            enhancedPaths={enhancedPaths}
            onGoToScan={() => setActiveSection("scan")}
          />
        )}

        {activeSection === "print" && (
          <PrintView
            initialFilePath={pendingPrintFile}
            onClearInitialFile={() => setPendingPrintFile("")}
          />
        )}

        {activeSection === "settings" && (
          <PlaceholderView
            section="settings"
            title="Settings"
            subtitle="Configure default scan output folders, naming templates, and hardware preferences."
          />
        )}
      </main>
    </div>
  );
}

export default App;
